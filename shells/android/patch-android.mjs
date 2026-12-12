#!/usr/bin/env node
// Adjusts the Android project that `npx cap add android` generated:
//   - screen orientation
//   - immersive full-screen MainActivity (hides the status/navigation bars)
//   - versionName / versionCode (so a newer build can be installed over an older one)
//   - launcher icon from the game's icon
//
//   node patch-android.mjs --orientation landscape|portrait|auto --version-code 12
//
// The first two steps are required and fail loudly if the generated project
// looks different than expected. The icon step is best-effort.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ANDROID = path.join(HERE, "android");
const MAIN = path.join(ANDROID, "app", "src", "main");

const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : dflt; };
const orientation = arg("orientation", "landscape");
const versionCode = parseInt(arg("version-code", "1"), 10) || 1;
const report = JSON.parse(await fs.readFile(path.join(HERE, "www", "build-report.json"), "utf8"));

async function walk(dir, hit, out = []) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, hit, out); else if (hit(p)) out.push(p);
  }
  return out;
}

// ---- 1. orientation
const manifestPath = path.join(MAIN, "AndroidManifest.xml");
let manifest = await fs.readFile(manifestPath, "utf8");
const orient = { landscape: "sensorLandscape", portrait: "sensorPortrait" }[orientation];
if (orient) {
  if (!/<activity\b/.test(manifest)) throw new Error("AndroidManifest.xml has no <activity> element");
  if (/android:screenOrientation=/.test(manifest)) manifest = manifest.replace(/android:screenOrientation="[^"]*"/, `android:screenOrientation="${orient}"`);
  else manifest = manifest.replace(/<activity\b/, `<activity android:screenOrientation="${orient}"`);
  await fs.writeFile(manifestPath, manifest);
}
console.log("orientation: " + (orient || "auto (follows the device)"));

// ---- 2. immersive MainActivity
const found = await walk(path.join(MAIN, "java"), (p) => p.endsWith(path.sep + "MainActivity.java"));
if (found.length !== 1) throw new Error("Expected exactly one MainActivity.java, found " + found.length);
const pkg = (await fs.readFile(found[0], "utf8")).match(/^\s*package\s+([\w.]+)\s*;/m);
if (!pkg) throw new Error("MainActivity.java has no package line");
await fs.writeFile(found[0], `package ${pkg[1]};

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
`);
console.log("MainActivity: immersive mode in " + path.relative(HERE, found[0]));

// ---- 3. version (warn only: the APK still builds without it)
try {
  const gradlePath = path.join(ANDROID, "app", "build.gradle");
  let g = await fs.readFile(gradlePath, "utf8");
  const before = g;
  g = g.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`).replace(/versionName\s+"[^"]*"/, `versionName "${report.semver || "0.0.1"}"`);
  if (g === before) console.warn("::warning::Could not find versionCode/versionName in app/build.gradle; leaving defaults.");
  else await fs.writeFile(gradlePath, g);
  console.log(`version: ${report.semver} (code ${versionCode})`);
} catch (e) { console.warn("::warning::version patch skipped: " + e.message); }

// ---- 4. launcher icons (best effort)
try {
  const { default: sharp } = await import("sharp");
  const src = path.join(HERE, "www", "native-icon.png");
  const dens = { mdpi: [48, 108], hdpi: [72, 162], xhdpi: [96, 216], xxhdpi: [144, 324], xxxhdpi: [192, 432] };
  for (const [d, [legacy, adaptive]] of Object.entries(dens)) {
    const dir = path.join(MAIN, "res", "mipmap-" + d);
    await fs.mkdir(dir, { recursive: true });
    const square = await sharp(src).resize(legacy, legacy, { fit: "cover" }).png().toBuffer();
    await fs.writeFile(path.join(dir, "ic_launcher.png"), square);
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${legacy}" height="${legacy}"><circle cx="${legacy / 2}" cy="${legacy / 2}" r="${legacy / 2}"/></svg>`);
    await fs.writeFile(path.join(dir, "ic_launcher_round.png"), await sharp(square).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer());
    // adaptive icon: art sits inside the 66% safe zone of the 108dp canvas
    const inner = Math.round(adaptive * 0.62);
    const pad = Math.floor((adaptive - inner) / 2);
    const art = await sharp(src).resize(inner, inner, { fit: "cover" }).png().toBuffer();
    await fs.writeFile(path.join(dir, "ic_launcher_foreground.png"), await sharp(art).extend({
      top: pad, bottom: adaptive - inner - pad, left: pad, right: adaptive - inner - pad, background: { r: 0, g: 0, b: 0, alpha: 0 },
    }).png().toBuffer());
  }
  await fs.mkdir(path.join(MAIN, "res", "values"), { recursive: true });
  await fs.writeFile(path.join(MAIN, "res", "values", "ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n`);
  console.log("launcher icons generated from native-icon.png");
} catch (e) { console.warn("::warning::Launcher icon step skipped (the default icon will be used): " + e.message); }
