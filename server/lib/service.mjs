// The converter's backend logic, independent of the web server around it. Used by server/index.mjs
// (Railway, Docker, any Node host) and by the Vercel functions in api/.
//
// Every method returns { status, body, headers? } and never throws for expected problems.

import crypto from "node:crypto";
import { createGitHub, GitHubError } from "./github.mjs";
import { createRateLimiter, createTtlCache } from "./limits.mjs";
import { inspectZip, UserError } from "./validate.mjs";

export const PLATFORMS = ["both", "android", "windows"];
export const ORIENTATIONS = ["landscape", "portrait", "auto"];
const ID_RE = /^[a-f0-9]{10}$/;

// GitHub job names (see .github/workflows/build.yml) -> stable keys the web page understands
export const JOB_KEYS = { "Import assets": "import", "Android (APK)": "android", "Windows (EXE)": "windows", "Publish release": "publish" };
const KEY_ORDER = ["import", "android", "windows", "publish"];

const NO_STORE = { "Cache-Control": "no-store" };
const shortCache = (s) => ({ "Cache-Control": `public, max-age=0, s-maxage=${s}, stale-while-revalidate=${s * 3}` });

export function createService(config, { github, now = Date.now, randomId = () => crypto.randomBytes(5).toString("hex"), log = console, statusTtlMs = 4000 } = {}) {
  const gh = github || (config.enabled ? createGitHub(config) : null);
  const limiter = createRateLimiter({ limit: config.buildsPerHourPerIp || Infinity, windowMs: 3600_000, now });
  const totalLimiter = createRateLimiter({ limit: config.buildsPerHourTotal || Infinity, windowMs: 3600_000, now });
  const statusCache = createTtlCache({ ttlMs: statusTtlMs, now });
  const readyCache = createTtlCache({ ttlMs: 60_000, max: 4, now });

  const fail = (status, code, message, headers = {}) => ({ status, body: { ok: false, code, message }, headers: { ...NO_STORE, ...headers } });
  const unavailable = () => fail(503, "unavailable", "The build service is temporarily unavailable. Please try again in a few minutes.");

  // GitHub rejected our own credentials or settings: a problem for the site owner, not the visitor.
  function reportUpstream(where, e) {
    log.error(`[${where}] GitHub said ${e.status || "no response"}: ${e.message}` +
      (e.status === 401 ? " (the GITHUB_TOKEN is wrong or expired)" : e.status === 403 || e.status === 404 ? " (check that the token can use Contents and Actions on GITHUB_REPO)" : ""));
  }

  // ------------------------------------------------------------------ GET /api/config
  async function getConfig() {
    const base = {
      ok: true, maxZipBytes: config.maxZipBytes, retentionDays: config.retentionDays,
      repo: config.enabled ? config.repo : null,
    };
    if (!config.enabled) {
      return { status: 200, body: { ...base, ready: false, message: "This converter isn't connected to a build server yet." }, headers: shortCache(30) };
    }
    let ready = readyCache.get("ready");
    if (ready === undefined) {
      try {
        await gh.repoInfo();
        ready = { ready: true };
        readyCache.set("ready", ready, 60_000);
      } catch (e) {
        if (e instanceof GitHubError && e.status) reportUpstream("config", e);
        ready = { ready: false, message: "The build service can't reach GitHub right now. Please try again in a few minutes." };
        readyCache.set("ready", ready, 15_000);
      }
    }
    return { status: 200, body: { ...base, ...ready }, headers: shortCache(15) };
  }

  // ------------------------------------------------------------------ POST /api/build
  async function postBuild({ query, ip, body }) {
    if (!config.enabled) return fail(503, "not_configured", "This converter isn't connected to a build server yet.");

    const platforms = query.get("platforms") || "both";
    const orientation = query.get("orientation") || "landscape";
    const allowMissing = ["1", "true"].includes(query.get("allowMissing") || "");
    if (!PLATFORMS.includes(platforms) || !ORIENTATIONS.includes(orientation)) return fail(400, "bad_request", "Unknown build options.");

    const gate = limiter.peek(ip);
    if (!gate.allowed) {
      // If this address belongs to the host's proxy rather than to a visitor, everyone shares one allowance:
      // the owner sees that here and can set TRUST_PROXY_HOPS or BUILDS_PER_HOUR_PER_IP=0.
      log.warn(`[build] ${ip} reached ${config.buildsPerHourPerIp} builds/hour. If that is a proxy address and not a visitor, set TRUST_PROXY_HOPS or BUILDS_PER_HOUR_PER_IP=0.`);
      return fail(429, "rate_limited", `You've started several builds recently. Please wait about ${Math.ceil(gate.retryAfterSec / 60)} minute(s) and try again.`, { "Retry-After": String(gate.retryAfterSec) });
    }
    const crowd = totalLimiter.peek("all");
    if (!crowd.allowed) {
      return fail(503, "busy", "Lots of games are being built right now. Please try again in a little while.", { "Retry-After": String(crowd.retryAfterSec) });
    }

    let info;
    try {
      info = inspectZip(body, { maxUrls: config.maxUrls });
    } catch (e) {
      if (e instanceof UserError) return fail(e.status, e.code, e.message);
      throw e;
    }

    try {
      if (await gh.countActive() >= config.maxActiveBuilds) {
        return fail(503, "busy", "Lots of games are being built right now. Please try again in a few minutes.", { "Retry-After": "120" });
      }

      const id = randomId();
      const zipPath = `games/web-${info.slug}-${id}.zip`;
      const file = await gh.putFile(zipPath, body, `Add ${zipPath} (web upload)`, config.uploadBranch);
      let run;
      try {
        // The workflow file comes from the default branch; the zip itself is read from the upload branch.
        run = await gh.dispatch(await gh.defaultBranch(), { zip_path: zipPath, zip_ref: file.branch, platforms, orientation, allow_missing: allowMissing ? "true" : "false" });
      } catch (e) {
        // the build never started, so don't leave the upload behind
        if (file.sha) await gh.deleteFile(zipPath, file.sha, file.branch, `Remove ${zipPath} (build did not start)`).catch(() => {});
        throw e;
      }
      limiter.hit(ip);
      totalLimiter.hit("all");
      return {
        status: 202,
        body: { ok: true, id, runId: run.runId, title: info.title, version: info.version, assetLinks: info.urlCount },
        headers: NO_STORE,
      };
    } catch (e) {
      if (e instanceof GitHubError) {
        reportUpstream("build", e);
        return e.status === 429 || (e.status === 403 && /rate limit/i.test(e.message))
          ? fail(503, "busy", "The build service is busy. Please try again in a few minutes.", { "Retry-After": "120" })
          : unavailable();
      }
      throw e;
    }
  }

  // ------------------------------------------------------------------ GET /api/status
  async function getStatus({ query }) {
    if (!config.enabled) return fail(503, "not_configured", "This converter isn't connected to a build server yet.");
    const id = query.get("id") || "";
    const runParam = query.get("run") || "";
    if (!ID_RE.test(id) || (runParam && !/^\d{1,15}$/.test(runParam))) return fail(400, "bad_request", "Unknown build.");

    const cacheKey = id + ":" + runParam;
    const cached = statusCache.get(cacheKey);
    if (cached) return cached;

    try {
      // A run belongs to this request only if its title ends with the request's random id.
      const mine = (r) => r && typeof r.display_title === "string" && r.display_title.endsWith(`-${id}.zip`);
      let run = null;
      if (runParam) {
        run = await gh.getRun(runParam);
        if (!mine(run)) return fail(404, "not_found", "That build doesn't exist.");
      } else {
        run = (await gh.listRuns({ event: "workflow_dispatch" })).find(mine) || null;
      }

      if (!run) {
        const res = { status: 200, body: { ok: true, state: "waiting", jobs: [] }, headers: shortCache(3) };
        statusCache.set(cacheKey, res, Math.min(3000, statusTtlMs));
        return res;
      }

      const jobs = await gh.getJobs(run.id);
      const res = { status: 200, body: await describeRun(run, jobs), headers: shortCache(4) };
      statusCache.set(cacheKey, res, res.body.state === "succeeded" || res.body.state === "failed" ? Math.max(statusTtlMs, 60_000) : statusTtlMs);
      return res;
    } catch (e) {
      if (e instanceof GitHubError) {
        if (e.status === 404) return fail(404, "not_found", "That build doesn't exist.");
        reportUpstream("status", e);
        return fail(502, "upstream", "Couldn't check the build just now. Trying again…");
      }
      throw e;
    }
  }

  async function describeRun(run, jobs) {
    const known = jobs.filter((j) => JOB_KEYS[j.name]);
    const outJobs = known
      .filter((j) => j.conclusion !== "skipped")
      .map((j) => ({
        key: JOB_KEYS[j.name],
        status: j.status === "completed" ? (j.conclusion === "success" ? "ok" : "bad") : j.status === "in_progress" ? "run" : "wait",
      }))
      .sort((a, b) => KEY_ORDER.indexOf(a.key) - KEY_ORDER.indexOf(b.key));

    const body = { ok: true, runId: run.id, runUrl: run.html_url, jobs: outJobs };

    if (run.status !== "completed") {
      body.state = jobs.some((j) => j.status === "in_progress" || j.status === "completed") ? "running" : "queued";
      return body;
    }

    if (run.conclusion === "success") {
      body.state = "succeeded";
      body.downloads = [];
      body.releaseUrl = `https://github.com/${config.repo}/releases`;
      const rel = await gh.getReleaseByTag("build-" + run.run_number);
      if (rel) {
        body.releaseUrl = rel.html_url || body.releaseUrl;
        for (const a of rel.assets || []) {
          body.downloads.push({
            kind: /\.apk$/i.test(a.name) ? "apk" : /\.exe$/i.test(a.name) ? "exe" : "other",
            name: a.name, size: a.size, url: a.browser_download_url,
          });
        }
      }
      return body;
    }

    body.state = "failed";
    body.conclusion = run.conclusion || "failure";
    const bad = jobs.find((j) => ["failure", "timed_out", "cancelled"].includes(j.conclusion));
    if (bad) {
      const step = (bad.steps || []).find((s) => ["failure", "timed_out", "cancelled"].includes(s.conclusion));
      body.failure = { job: JOB_KEYS[bad.name] || null, step: step ? step.name : null, assets: JOB_KEYS[bad.name] === "import" && !!step && /Download|Check/i.test(step.name) };
    }
    return body;
  }

  return { getConfig, postBuild, getStatus, config };
}
