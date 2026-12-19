#!/usr/bin/env node
// Daily housekeeping, run by .github/workflows/cleanup.yml:
//
//   1. deletes the releases (and their tags) that the converter website created and that are older than
//      RETENTION_DAYS. Releases you built yourself, without the website, are never touched.
//   2. when no build is running, deletes the upload branch, so uploaded zips (and the history that holds
//      them) never pile up. The website creates the branch again on the next upload.
//
// Settings come from the environment: GITHUB_TOKEN, GITHUB_REPOSITORY (both set by GitHub Actions),
// GITHUB_API_URL (also set by Actions), RETENTION_DAYS (14), UPLOAD_BRANCH (uploads), WORKFLOW_FILE (build.yml).

import path from "node:path";
import { pathToFileURL } from "node:url";

// The release job in build.yml writes this into the notes of every release made for a website visitor.
export const WEB_BUILD_MARKER = "<!-- draco-web-build -->";

const ACTIVE = ["queued", "in_progress", "waiting", "requested", "pending"];

export async function prune(env = process.env, { now = Date.now, log = console.log } = {}) {
  const token = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  if (!token || !repo) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY must be set");
  const api = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
  const days = Number(env.RETENTION_DAYS || 14);
  const uploadBranch = env.UPLOAD_BRANCH || "uploads";
  const workflow = env.WORKFLOW_FILE || "build.yml";
  if (!(days >= 1 && days <= 365)) throw new Error("RETENTION_DAYS must be between 1 and 365");
  const cutoff = now() - days * 86400_000;

  async function call(method, path, { allow = [] } = {}) {
    const res = await fetch(api + path, {
      method,
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "dracoengine-to-apk-cleanup" },
    });
    const text = await res.text();
    if (!res.ok && !allow.includes(res.status)) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 200)}`);
    try { return text ? JSON.parse(text) : {}; } catch { return {}; }
  }

  const result = { releasesDeleted: [], branchDeleted: false, skippedBranch: null };

  // ---- 1. old releases made for website visitors
  // Every page is read first and only then is anything deleted: deleting while paging would shift the pages and skip releases.
  const all = [];
  for (let page = 1; page <= 30; page++) {
    const releases = await call("GET", `/repos/${repo}/releases?per_page=100&page=${page}`);
    if (!Array.isArray(releases) || !releases.length) break;
    all.push(...releases);
    if (releases.length < 100) break;
  }
  for (const r of all) {
    if (!/^build-\d+$/.test(r.tag_name || "") || !String(r.body || "").includes(WEB_BUILD_MARKER)) continue;
    const created = Date.parse(r.published_at || r.created_at || "");
    if (!(created < cutoff)) continue;
    await call("DELETE", `/repos/${repo}/releases/${r.id}`);
    await call("DELETE", `/repos/${repo}/git/refs/tags/${encodeURIComponent(r.tag_name)}`, { allow: [404, 422] });
    result.releasesDeleted.push(r.tag_name);
    log(`Deleted release ${r.tag_name} (older than ${days} days)`);
  }
  if (!result.releasesDeleted.length) log("No expired releases.");

  // ---- 2. the upload branch, but only while nothing is building
  const info = await call("GET", `/repos/${repo}`);
  if (uploadBranch === info.default_branch) {
    result.skippedBranch = "it is the default branch";
  } else {
    let busy = 0;
    for (const status of ACTIVE) {
      const out = await call("GET", `/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/runs?status=${status}&per_page=1`);
      busy += Number(out.total_count) || 0;
    }
    if (busy) result.skippedBranch = `${busy} build(s) are still running`;
  }

  if (result.skippedBranch) {
    log(`Kept the branch ${uploadBranch}: ${result.skippedBranch}.`);
  } else {
    const refPath = uploadBranch.split("/").map(encodeURIComponent).join("/");
    const found = await call("GET", `/repos/${repo}/git/ref/heads/${refPath}`, { allow: [404] });
    if (found && found.ref) {
      await call("DELETE", `/repos/${repo}/git/refs/heads/${refPath}`, { allow: [404, 422] });
      result.branchDeleted = true;
      log(`Deleted the branch ${uploadBranch}.`);
    } else {
      log(`The branch ${uploadBranch} does not exist: nothing to delete.`);
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  prune().catch((e) => { console.error("::error::" + e.message); process.exit(1); });
}
