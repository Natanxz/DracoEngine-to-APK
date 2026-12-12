#!/usr/bin/env node
// Turns the game's icon into the 512x512 PNG the native shells need, when the
// icon is a JPG/WebP/GIF/SVG or a PNG smaller than 256 px (prepare-game.mjs
// records that as nativeIcon.convertFrom). Needs `sharp`, so run it from a
// folder where sharp is installed (shells/android or shells/electron):
//
//   node ../../tools/make-icon.mjs <www-dir>
//
// Best effort: if anything goes wrong the default icon stays and the build continues.

import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const dir = process.argv[2];
if (!dir) { console.error("Usage: node tools/make-icon.mjs <www-dir>"); process.exit(1); }

const reportPath = path.join(dir, "build-report.json");
const report = JSON.parse(await fs.readFile(reportPath, "utf8"));
const from = report.nativeIcon && report.nativeIcon.convertFrom;
if (!from) { console.log("icon: nothing to convert (" + (report.nativeIcon && report.nativeIcon.source) + ")"); process.exit(0); }

try {
  // resolve sharp from the working directory, not from tools/
  const sharp = createRequire(path.join(process.cwd(), "noop.js"))("sharp");
  await sharp(path.join(dir, from)).resize(512, 512, { fit: "cover" }).png().toFile(path.join(dir, "native-icon.png"));
  report.nativeIcon = { source: "game", width: 512, height: 512, convertedFrom: from };
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(`icon: converted ${from} to a 512x512 PNG`);
} catch (e) {
  console.warn(`::warning::Could not convert the game icon (${from}); the default icon is used. ${e.message}`);
}
