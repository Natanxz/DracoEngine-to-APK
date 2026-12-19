// A stand-in for api.github.com used by the server and page tests. It answers only the calls the
// converter makes, with the same response shapes the real API uses, and it checks what it receives
// (token, branch, file contents) so a wrong request fails the test instead of passing silently.

import http from "node:http";
import crypto from "node:crypto";

export const FAKE_TOKEN = "ghp_faketoken_for_tests_only";
const REPO = "/repos/test/repo";
const WF = REPO + "/actions/workflows/build.yml";

export async function startFakeGitHub() {
  const state = {
    branches: new Set(["main"]), // branches that exist
    releases: [],              // { id, tag_name, body, published_at } - what GET /releases lists
    tags: new Set(),           // tag names that exist
    deleted: [],               // what DELETE calls removed: "release:<id>", "tag:<name>", "branch:<name>"
    files: new Map(),          // path -> { sha, bytes, branch }
    conflictsLeft: 0,          // answer the next N contents PUT/DELETE calls with 409 (two commits landing at once)
    runs: [],                  // newest last
    requests: [],              // every call: { method, path, query, auth, body }
    outcome: "success",        // what finished builds do: "success" | "failure"
    returnRunId: true,         // dispatch answers 200 + workflow_run_id (new) or 204 (old behaviour)
    rejectReturnFlag: false,   // dispatch answers 422 when return_run_details is sent (an older GitHub)
    failDispatch: null,        // e.g. { status: 500, message: "boom" }
    activeExtra: 0,            // pretend this many other builds are already running
    badToken: false,           // answer 401 to everything
    stepsToFinish: 4,          // how many status checks until a build is done
  };

  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(body === null ? undefined : JSON.stringify(body));
  };
  const readJson = (req) => new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null); } catch { resolve("INVALID"); } });
  });

  const jobsFor = (run) => {
    const p = run.inputs.platforms;
    const want = (n) => (n === "android" ? p !== "windows" : p !== "android");
    const done = run.step >= state.stepsToFinish;
    const failed = done && state.outcome === "failure";
    const job = (name, status, conclusion, steps = []) => ({ id: Math.floor(Math.random() * 1e9), name, status, conclusion, steps });
    const stage = Math.min(run.step, state.stepsToFinish);
    if (failed) {
      return [
        job("Import assets", "completed", "failure", [{ name: "Check the zip path", conclusion: "success" }, { name: "Download every asset into the app", conclusion: "failure" }]),
        job("Android (APK)", "completed", "skipped"), job("Windows (EXE)", "completed", "skipped"), job("Publish release", "completed", "skipped"),
        job("Remove uploaded zip", "completed", "success"),
      ];
    }
    const state2 = (needStage) => (done ? ["completed", "success"] : stage >= needStage ? ["in_progress", null] : ["queued", null]);
    const [is, ic] = stage >= 3 || done ? ["completed", "success"] : stage >= 2 ? ["in_progress", null] : ["queued", null];
    return [
      job("Import assets", is, ic),
      want("android") ? job("Android (APK)", ...state2(3)) : job("Android (APK)", "completed", "skipped"),
      want("windows") ? job("Windows (EXE)", ...state2(3)) : job("Windows (EXE)", "completed", "skipped"),
      job("Publish release", ...(done ? ["completed", "success"] : ["queued", null])),
    ];
  };

  const runView = (run) => {
    const done = run.step >= state.stepsToFinish;
    return {
      id: run.id, run_number: run.number, display_title: "Build " + run.inputs.zip_path, event: "workflow_dispatch",
      path: ".github/workflows/build.yml", html_url: `https://github.com/test/repo/actions/runs/${run.id}`,
      status: done ? "completed" : run.step >= 2 ? "in_progress" : "queued",
      conclusion: done ? (state.outcome === "failure" ? "failure" : "success") : null,
    };
  };

  function this_drop(name) { state.branches.delete(name); for (const [k, v] of state.files) if (v.branch === name) state.files.delete(k); }

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const p = u.pathname;
    const method = req.method;
    const body = method === "GET" ? null : await readJson(req);
    state.requests.push({ method, path: p, query: u.search, auth: req.headers.authorization || null, body });

    if (state.badToken || req.headers.authorization !== "Bearer " + FAKE_TOKEN) return json(res, 401, { message: "Bad credentials" });
    if (body === "INVALID") return json(res, 400, { message: "Problems parsing JSON" });

    if (method === "GET" && p === REPO) return json(res, 200, { full_name: "test/repo", default_branch: "main" });

    // refs: branches are looked up and created the way the real API does it
    let rm = p.match(new RegExp("^" + REPO + "/git/ref/heads/(.+)$"));
    if (method === "GET" && rm) {
      const name = decodeURIComponent(rm[1]);
      return state.branches.has(name) ? json(res, 200, { ref: "refs/heads/" + name, object: { sha: "1".repeat(40) } }) : json(res, 404, { message: "Not Found" });
    }
    if (method === "POST" && p === REPO + "/git/refs") {
      const name = body && typeof body.ref === "string" ? body.ref.replace(/^refs\/heads\//, "") : "";
      if (!name || !/^[0-9a-f]{40}$/.test(body.sha || "")) return json(res, 422, { message: "Invalid request" });
      if (state.branches.has(name)) return json(res, 422, { message: "Reference already exists" });
      state.branches.add(name);
      return json(res, 201, { ref: body.ref, object: { sha: body.sha } });
    }

    // releases and refs, for the cleanup script
    if (method === "GET" && p === REPO + "/releases") {
      const per = Number(u.searchParams.get("per_page") || 30), page = Number(u.searchParams.get("page") || 1);
      return json(res, 200, state.releases.slice((page - 1) * per, page * per));
    }
    rm = p.match(new RegExp("^" + REPO + "/releases/(\\d+)$"));
    if (method === "DELETE" && rm) {
      const i = state.releases.findIndex((r) => r.id === Number(rm[1]));
      if (i < 0) return json(res, 404, { message: "Not Found" });
      state.releases.splice(i, 1); state.deleted.push("release:" + rm[1]);
      return json(res, 204, null);
    }
    rm = p.match(new RegExp("^" + REPO + "/git/refs/tags/(.+)$"));
    if (method === "DELETE" && rm) {
      const name = decodeURIComponent(rm[1]);
      if (!state.tags.has(name)) return json(res, 422, { message: "Reference does not exist" });
      state.tags.delete(name); state.deleted.push("tag:" + name);
      return json(res, 204, null);
    }
    rm = p.match(new RegExp("^" + REPO + "/git/refs/heads/(.+)$"));
    if (method === "DELETE" && rm) {
      const name = decodeURIComponent(rm[1]);
      if (!state.branches.has(name)) return json(res, 422, { message: "Reference does not exist" });
      if (name === "main") return json(res, 422, { message: "Cannot delete the default branch" });
      this_drop(name); state.deleted.push("branch:" + name);
      return json(res, 204, null);
    }

    const file = p.startsWith(REPO + "/contents/") ? decodeURIComponent(p.slice((REPO + "/contents/").length)) : null;
    if (file && (method === "PUT" || method === "DELETE") && state.conflictsLeft > 0) {
      state.conflictsLeft--;
      return json(res, 409, { message: "is at 5e1f but expected 3c2a" });
    }
    if (file && method === "GET") {
      const f = state.files.get(file);
      if (!f || f.branch !== (u.searchParams.get("ref") || "main")) return json(res, 404, { message: "Not Found" });
      return json(res, 200, { path: file, sha: f.sha, type: "file" });
    }
    if (file && method === "PUT") {
      if (!body || typeof body.message !== "string" || typeof body.content !== "string" || typeof body.branch !== "string") return json(res, 422, { message: "Invalid request: message, content and branch are required" });
      if (!state.branches.has(body.branch)) return json(res, 404, { message: "Branch " + body.branch + " not found" });
      if (state.files.has(file) && body.sha !== state.files.get(file).sha) return json(res, 422, { message: "Invalid request: sha wasn't supplied" });
      const bytes = Buffer.from(body.content, "base64");
      const sha = crypto.createHash("sha1").update(bytes).digest("hex");
      state.files.set(file, { sha, bytes, branch: body.branch });
      return json(res, 201, { content: { path: file, sha }, commit: { sha: crypto.randomBytes(20).toString("hex") } });
    }
    if (file && method === "DELETE") {
      const f = state.files.get(file);
      if (!f) return json(res, 404, { message: "Not Found" });
      if (!body || body.sha !== f.sha || body.branch !== f.branch || typeof body.message !== "string") return json(res, 409, { message: "does not match " + f.sha });
      state.files.delete(file);
      return json(res, 200, { commit: { sha: "deadbeef" } });
    }

    if (method === "POST" && p === WF + "/dispatches") {
      if (state.failDispatch) return json(res, state.failDispatch.status, { message: state.failDispatch.message });
      if (!body || body.ref !== "main" || !body.inputs) return json(res, 422, { message: "Required input 'zip_path' not provided" });
      if (state.rejectReturnFlag && "return_run_details" in body) return json(res, 422, { message: "Unexpected inputs provided: return_run_details" });
      const committed = state.files.get(body.inputs.zip_path);
      if (!committed || committed.branch !== (body.inputs.zip_ref || "main")) return json(res, 422, { message: "test setup error: the zip was not committed to " + (body.inputs.zip_ref || "main") + " before the dispatch" });
      const run = { id: 7000 + state.runs.length, number: 41 + state.runs.length, inputs: body.inputs, step: 0 };
      state.runs.push(run);
      if (state.returnRunId && "return_run_details" in body) return json(res, 200, { workflow_run_id: run.id, run_url: `https://api.github.com${REPO}/actions/runs/${run.id}`, html_url: `https://github.com/test/repo/actions/runs/${run.id}` });
      return json(res, 204, null);
    }

    if (method === "GET" && p === WF + "/runs") {
      const status = u.searchParams.get("status");
      const views = state.runs.map(runView).reverse();
      if (status) {
        const n = views.filter((r) => r.status === status).length + (status === "in_progress" ? state.activeExtra : 0);
        return json(res, 200, { total_count: n, workflow_runs: views.filter((r) => r.status === status).slice(0, Number(u.searchParams.get("per_page") || 30)) });
      }
      return json(res, 200, { total_count: views.length, workflow_runs: views.slice(0, Number(u.searchParams.get("per_page") || 30)) });
    }

    let m = p.match(new RegExp("^" + REPO + "/actions/runs/(\\d+)$"));
    if (method === "GET" && m) {
      const run = state.runs.find((r) => r.id === Number(m[1]));
      if (!run) return json(res, 404, { message: "Not Found" });
      return json(res, 200, runView(run));
    }
    m = p.match(new RegExp("^" + REPO + "/actions/runs/(\\d+)/jobs$"));
    if (method === "GET" && m) {
      const run = state.runs.find((r) => r.id === Number(m[1]));
      if (!run) return json(res, 404, { message: "Not Found" });
      const jobs = jobsFor(run);
      run.step++; // every status check that reaches the jobs moves the fake build one stage on
      return json(res, 200, { total_count: jobs.length, jobs });
    }

    m = p.match(new RegExp("^" + REPO + "/releases/tags/build-(\\d+)$"));
    if (method === "GET" && m) {
      const run = state.runs.find((r) => r.number === Number(m[1]));
      if (!run || state.outcome === "failure") return json(res, 404, { message: "Not Found" });
      const slug = run.inputs.zip_path.replace(/^games\/web-/, "").replace(/-[a-f0-9]{10}\.zip$/, "");
      const dl = (name) => `https://github.com/test/repo/releases/download/build-${run.number}/${name}`;
      const assets = [];
      if (run.inputs.platforms !== "windows") assets.push({ name: `${slug}-1.2.3-android.apk`, size: 12582912, browser_download_url: dl(`${slug}-1.2.3-android.apk`) });
      if (run.inputs.platforms !== "android") assets.push({ name: `${slug}-1.2.3-windows-x64.exe`, size: 73400320, browser_download_url: dl(`${slug}-1.2.3-windows-x64.exe`) });
      return json(res, 200, { html_url: `https://github.com/test/repo/releases/tag/build-${run.number}`, assets });
    }

    return json(res, 500, { message: "fake GitHub has no route for " + method + " " + p });
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: "http://127.0.0.1:" + server.address().port,
    state,
    // what the nightly cleanup does: removes the upload branch together with every file on it
    dropBranch: (name) => this_drop(name),
    reset() { state.branches = new Set(["main"]); state.releases = []; state.tags = new Set(); state.deleted = []; state.conflictsLeft = 0; state.files.clear(); state.runs.length = 0; state.requests.length = 0; Object.assign(state, { outcome: "success", returnRunId: true, rejectReturnFlag: false, failDispatch: null, activeExtra: 0, badToken: false, stepsToFinish: 4 }); },
    close: () => new Promise((r) => server.close(r)),
  };
}
