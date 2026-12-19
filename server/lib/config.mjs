// Reads the server settings from environment variables.
//
// Only GITHUB_TOKEN and GITHUB_REPO are required. The token stays on the server: it is never sent
// to a browser, never logged, and never part of any API response.

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH_RE = /^[A-Za-z0-9._\/-]+$/;

export function loadConfig(env = process.env) {
  const problems = [];

  const int = (name, def, min, max) => {
    const raw = env[name];
    if (raw === undefined || String(raw).trim() === "") return def;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) {
      problems.push(`${name} must be a number between ${min} and ${max} (got "${raw}")`);
      return def;
    }
    return Math.floor(n);
  };

  const token = String(env.GITHUB_TOKEN || "").trim();
  const repo = String(env.GITHUB_REPO || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  const branch = String(env.GITHUB_BRANCH || "").trim();
  // Uploaded game zips go to their own branch. If they were committed to the main branch, every visitor's
  // upload would count as a push and make Vercel / Railway redeploy this very website.
  const uploadBranch = String(env.UPLOAD_BRANCH || "uploads").trim();
  const workflow = String(env.WORKFLOW_FILE || "build.yml").trim();

  if (!token) problems.push("GITHUB_TOKEN is not set");
  else if (/\s/.test(token)) problems.push("GITHUB_TOKEN contains whitespace");
  if (!repo) problems.push("GITHUB_REPO is not set (use owner/name)");
  else if (!REPO_RE.test(repo)) problems.push(`GITHUB_REPO must look like owner/name (got "${repo}")`);
  if (branch && !BRANCH_RE.test(branch)) problems.push(`GITHUB_BRANCH has unusual characters (got "${branch}")`);
  if (!BRANCH_RE.test(uploadBranch) || uploadBranch.includes("..")) problems.push(`UPLOAD_BRANCH has unusual characters (got "${uploadBranch}")`);
  if (!/^[A-Za-z0-9._-]+\.ya?ml$/.test(workflow)) problems.push(`WORKFLOW_FILE must be a workflow file name (got "${workflow}")`);

  return {
    token,
    repo,
    branch,
    uploadBranch,
    workflow,
    apiUrl: String(env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, ""),
    // Vercel rejects request bodies above 4.5 MB, so the default stays safely below that.
    maxZipBytes: int("MAX_ZIP_BYTES", 4_000_000, 10_000, 200_000_000),
    maxUrls: int("MAX_ASSET_LINKS", 3000, 1, 5000),
    maxActiveBuilds: int("MAX_ACTIVE_BUILDS", 6, 1, 100),
    // 0 switches a limit off. The per-visitor limit depends on knowing the visitor's address, which a
    // host's proxy chain can blur; the global limit and MAX_ACTIVE_BUILDS do not depend on it.
    buildsPerHourPerIp: int("BUILDS_PER_HOUR_PER_IP", 8, 0, 1000),
    buildsPerHourTotal: int("MAX_BUILDS_PER_HOUR", 120, 0, 10000),
    retentionDays: int("RETENTION_DAYS", 14, 1, 365),
    // How many extra proxies sit between this server and the visitor beyond the host's own private ones.
    trustProxyHops: int("TRUST_PROXY_HOPS", 0, 0, 5),
    port: int("PORT", 3000, 1, 65535),
    host: String(env.HOST || "0.0.0.0"),
    problems,
    enabled: problems.length === 0,
  };
}
