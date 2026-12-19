#!/usr/bin/env node
// Used by .github/workflows/pages.yml: when the converter page is published on GitHub Pages while the
// build server lives somewhere else (Railway, Vercel...), this points docs/config.js at that server.
//
//   API_URL=https://my-converter.up.railway.app node tools/ci/write-config.mjs [docs/config.js]

import fs from "node:fs";

const file = process.argv[2] || "docs/config.js";
let url;
try { url = new URL(String(process.env.API_URL || "").trim()); } catch { /* handled below */ }
if (!url || url.protocol !== "https:") {
  console.error("::error::The repository variable CONVERTER_API_URL must be a full address starting with https:// (for example https://my-converter.up.railway.app).");
  process.exit(1);
}
const text = `// Written by .github/workflows/pages.yml from the CONVERTER_API_URL repository variable.\nwindow.DRACO_CONFIG = ${JSON.stringify({ apiBase: url.origin })};\n`;
fs.writeFileSync(file, text);
console.log(`Wrote ${file}: apiBase = ${url.origin}`);
