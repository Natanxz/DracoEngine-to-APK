#!/usr/bin/env node
// Writes capacitor.config.json for one game. Run from shells/android after the
// prepared bundle has been copied to ./www:
//
//   node configure.mjs

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const report = JSON.parse(await fs.readFile(path.join(HERE, "www", "build-report.json"), "utf8"));

// strings.xml is written from this, so keep XML-special characters out of the label.
const appName = String(report.title).replace(/[<>&"'\\\u0000-\u001f]/g, "").trim().slice(0, 30) || "Game";

const config = {
  appId: report.appId,
  appName,
  webDir: "www",
  backgroundColor: "#000000",
  server: { androidScheme: "https" },
  android: { allowMixedContent: false, backgroundColor: "#000000" },
};
await fs.writeFile(path.join(HERE, "capacitor.config.json"), JSON.stringify(config, null, 2) + "\n");
console.log(`Capacitor config written: ${appName} (${report.appId})`);
