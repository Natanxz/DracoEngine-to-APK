#!/usr/bin/env node
// Fills in shells/electron for one game: copies the prepared bundle to ./www,
// the icon to ./build/icon.png, and sets name/version/appId in package.json.
//
//   node shells/electron/configure.mjs <www-dir>

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) { console.error("Usage: node shells/electron/configure.mjs <www-dir>"); process.exit(1); }

const report = JSON.parse(await fs.readFile(path.join(src, "build-report.json"), "utf8"));

await fs.rm(path.join(HERE, "www"), { recursive: true, force: true });
await fs.cp(src, path.join(HERE, "www"), { recursive: true });
await fs.mkdir(path.join(HERE, "build"), { recursive: true });
await fs.copyFile(path.join(src, "native-icon.png"), path.join(HERE, "build", "icon.png"));

const pkgPath = path.join(HERE, "package.json");
const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8"));
// Windows file names cannot hold  < > : " / \ | ? *
const productName = String(report.title).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim().slice(0, 60) || "Game";
pkg.name = report.slug;
pkg.version = report.semver || "0.0.1";
pkg.productName = productName;
pkg.description = report.title;
pkg.build.appId = report.appId;
pkg.build.productName = productName;
await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
console.log(`Electron shell ready: ${productName} ${pkg.version} (${report.appId}), icon from ${report.nativeIcon.source} ${report.nativeIcon.width}px`);
