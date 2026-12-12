#!/usr/bin/env node
// Prints a Markdown summary of build-report.json (used for the GitHub job summary).
//   node tools/summarize-report.mjs <build-report.json> >> "$GITHUB_STEP_SUMMARY"

import fs from "node:fs/promises";

const file = process.argv[2];
let r;
try { r = JSON.parse(await fs.readFile(file, "utf8")); } catch { console.log("### Asset import\n\nNo report was written - the importer stopped before it finished. See the step log."); process.exit(0); }

const mb = (r.bytes / 1048576).toFixed(1);
const out = [
  `### ${r.title} ${r.version}`,
  "",
  `- Remote links found: **${r.counts.remoteUrls}**`,
  `- Imported into the app: **${r.counts.imported}** (${r.counts.files} files, ${mb} MB)`,
  `- Could not download: **${r.counts.failed}**`,
  `- Left as web links (not image/audio/video): ${r.counts.keptAsLink}`,
  `- Android package: \`${r.appId}\``,
  `- App icon: ${r.nativeIcon.source === "game" ? "the game's own icon" : r.nativeIcon.convertFrom ? `the game's icon (${r.nativeIcon.convertFrom}), converted to PNG while building` : "default icon (the game has no icon)"}`,
];
if (r.failed.length) {
  out.push("", "#### Links that failed", "", "The game would be missing these. Fix them in the editor, or build with *allow_missing* to continue anyway.", "");
  for (const f of r.failed.slice(0, 50)) out.push(`- ${f.url} - ${f.reason}`);
  if (r.failed.length > 50) out.push(`- ... and ${r.failed.length - 50} more (see build-report.json)`);
}
console.log(out.join("\n"));
