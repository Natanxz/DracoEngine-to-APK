// A small GitHub REST client: just the calls the converter needs, plain fetch, no dependencies.

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGitHub({ token, repo, apiUrl = "https://api.github.com", branch = "", workflow = "build.yml", fetchImpl = fetch, timeoutMs = 15000, sleep = realSleep }) {
  let cachedBranch = branch || "";
  const knownBranches = new Set(); // branches this process has already confirmed exist

  async function call(method, path, body, { allow404 = false } = {}) {
    let res;
    try {
      res = await fetchImpl(apiUrl + path, {
        method,
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "dracoengine-to-apk-server",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new GitHubError(0, "GitHub could not be reached: " + ((e && e.cause && e.cause.code) || (e && e.name) || "network error"));
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (res.status === 404 && allow404) return null;
    if (!res.ok) throw new GitHubError(res.status, (data && data.message) || "HTTP " + res.status);
    return data === null ? {} : data;
  }

  const R = "/repos/" + repo;
  const W = R + "/actions/workflows/" + encodeURIComponent(workflow);

  return {
    repoInfo: () => call("GET", R),

    async defaultBranch() {
      if (!cachedBranch) cachedBranch = (await call("GET", R)).default_branch || "main";
      return cachedBranch;
    },

    // Makes sure `name` exists, creating it from the tip of the default branch when it does not.
    async ensureBranch(name) {
      if (knownBranches.has(name)) return;
      const def = await this.defaultBranch();
      if (name !== def) {
        const found = await call("GET", R + "/git/ref/heads/" + encPath(name), undefined, { allow404: true });
        if (!found) {
          const base = await call("GET", R + "/git/ref/heads/" + encPath(def));
          try {
            await call("POST", R + "/git/refs", { ref: "refs/heads/" + name, sha: base.object.sha });
          } catch (e) {
            // another visitor's request created it a moment earlier: that is fine
            if (!(e instanceof GitHubError && e.status === 422 && /already exists/i.test(e.message))) throw e;
          }
        }
      }
      knownBranches.add(name);
    },

    // Commits a new file to `targetBranch`. Returns { sha, branch } so it can be removed again if the build never starts.
    async putFile(filePath, bytes, message, targetBranch) {
      const b = targetBranch || await this.defaultBranch();
      const body = { message, content: Buffer.from(bytes).toString("base64"), branch: b };
      for (let attempt = 1; ; attempt++) {
        try {
          await this.ensureBranch(b);
          const out = await call("PUT", R + "/contents/" + encPath(filePath), body);
          return { sha: out.content && out.content.sha, branch: b };
        } catch (e) {
          if (!(e instanceof GitHubError) || attempt >= 5) throw e;
          if (e.status === 409) { await sleep(150 * attempt + Math.floor(Math.random() * 150)); continue; } // two commits landed at once
          if (e.status === 404 && /branch/i.test(e.message)) { knownBranches.delete(b); continue; }          // the nightly cleanup removed the branch
          throw e;
        }
      }
    },

    async deleteFile(filePath, sha, branchName, message) {
      for (let attempt = 1; ; attempt++) {
        try {
          return await call("DELETE", R + "/contents/" + encPath(filePath), { message, sha, branch: branchName });
        } catch (e) {
          if (!(e instanceof GitHubError) || e.status !== 409 || attempt >= 4) throw e;
          await sleep(150 * attempt + Math.floor(Math.random() * 150));
        }
      }
    },

    // Starts the build. Returns { runId } (null when GitHub does not say which run it created).
    async dispatch(ref, inputs) {
      const send = (extra) => call("POST", W + "/dispatches", { ref, inputs, ...extra });
      let out;
      try {
        out = await send({ return_run_details: true });
      } catch (e) {
        // An older GitHub (e.g. Enterprise Server) may not know the flag: start the build without it.
        if (e instanceof GitHubError && e.status === 422 && /return_run_details/i.test(e.message)) out = await send({});
        else throw e;
      }
      const id = out && Number(out.workflow_run_id);
      return { runId: id > 0 ? id : null };
    },

    async listRuns(params = {}) {
      const q = new URLSearchParams({ per_page: "30", ...params });
      return (await call("GET", W + "/runs?" + q)).workflow_runs || [];
    },

    // runs of this workflow that are still queued or running
    async countActive() {
      let n = 0;
      for (const status of ["queued", "in_progress"]) {
        const out = await call("GET", W + "/runs?" + new URLSearchParams({ status, per_page: "1" }));
        n += Number(out.total_count) || 0;
      }
      return n;
    },

    getRun: (id) => call("GET", R + "/actions/runs/" + Number(id)),
    getJobs: async (id) => (await call("GET", R + "/actions/runs/" + Number(id) + "/jobs?per_page=30")).jobs || [],
    getReleaseByTag: (tag) => call("GET", R + "/releases/tags/" + encodeURIComponent(tag), undefined, { allow404: true }),
  };
}
