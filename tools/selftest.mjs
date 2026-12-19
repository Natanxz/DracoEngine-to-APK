#!/usr/bin/env node
// Self-test for prepare-game.mjs. No network and no npm packages needed:
// it serves generated PNG/WAV files from a local HTTP server, builds a game
// zip that points at them, runs the importer, and checks the result.
//
//   node tools/selftest.mjs [--keep <dir>]   (--keep leaves the built www/ in <dir>)

import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { prepareGame, readZip, androidAppId, semverOf, isPrivateAddress } from "./prepare-game.mjs";

// ------------------------------------------------------------ tiny file makers

function makePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) rgba(x, y).forEach((v, i) => { raw[row + 1 + x * 4 + i] = v; });
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}

function makeWav() {
  const samples = 800;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin(i / 8) * 3000), i * 2);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(8000, 24); h.writeUInt32LE(16000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

function makeZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name);
    const data = Buffer.from(content);
    const comp = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameBuf.length, 26);
    parts.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

// ------------------------------------------------------------ fixture server

const bgPng = makePng(320, 180, (x, y) => [30 + (x % 200), 60 + (y % 150), 140, 255]);
const iconPng = makePng(256, 256, (x, y) => [240, (x * 255 / 256) | 0, (y * 255 / 256) | 0, 255]);
const ariaPng = makePng(120, 240, (x, y) => (y > 40 && y < 210 && x > 25 && x < 95 ? [220, 120, 160, 255] : [0, 0, 0, 0]));
const smallPng = makePng(64, 64, (x, y) => [10, x * 4, y * 4, 255]);
const wav = makeWav();

function startServer() {
  let flakyHits = 0;
  const srv = http.createServer((req, res) => {
    const send = (code, type, body, extra = {}) => { res.writeHead(code, { "content-type": type, ...extra }); res.end(body); };
    switch (req.url.split("?")[0]) {
      case "/img/bg.png": return send(200, "image/png", bgPng);
      case "/img/bg-copy.png": return send(200, "image/png", bgPng);
      case "/img/icon.png": return send(200, "image/png", iconPng);
      case "/img/aria.png": return send(200, "image/png", ariaPng);
      case "/img/small.png": return send(200, "image/png", smallPng);
      case "/snd/theme": return send(200, "application/octet-stream", wav);
      case "/hop": return send(302, "text/plain", "", { location: "/img/aria.png" });
      case "/page": return send(200, "text/html", "<html><body>just a web page</body></html>");
      case "/flaky.png": return ++flakyHits === 1 ? send(503, "text/plain", "try later") : send(200, "image/png", bgPng);
      default: return send(404, "text/plain", "nope");
    }
  });
  return new Promise((resolve) => srv.listen(0, "127.0.0.1", () => resolve(srv)));
}

function fixtureGame(base) {
  const meta = { title: "Self Test Story", desc: base + "/page", tags: ["Test"], nsfw: false, icon: base + "/img/icon.png", background: base + "/img/bg.png" };
  const assets = {
    characters: [{ id: "aria", name: "Aria", items: [{ id: "aria_happy", url: base + "/hop" }, { id: "aria_calm", url: base + "/flaky.png" }] }],
    backgrounds: [
      { id: "bg_room", url: base + "/img/bg.png" },
      { id: "bg_copy", url: base + "/img/bg-copy.png" },
      { id: "bg_style", styleCode: "{ background: url('" + base + "/img/bg.png') center / cover; }" },
    ],
    utils: { buttons: [], dialogs: [], sounds: [{ id: "bgm_theme", url: base + "/snd/theme" }], misc: [{ id: "link_page", url: base + "/page" }] },
  };
  const scenes = {
    dynamic: [{
      id: "scene_1", kind: "dynamic", backgroundId: "bg_room", layout: "1:0", charSlots: ["aria_happy"], schemes: [],
      dialogs: [
        { id: "d1", speakerMode: "custom", speaker: "Aria", text: "Hello from the packaged game. Docs: " + base + "/page", actions: [{ action: "open_dialog", value: "d2" }] },
        { id: "d2", speakerMode: "custom", speaker: "Aria", text: "Pick a path.", actions: [{ action: "open_options", value: "opts" }] },
      ],
      optionsGroups: [{ id: "opts", options: [{ name: "Left", actions: [{ action: "jump_to_scene", value: "scene_2" }] }] }],
    }, {
      id: "scene_2", kind: "dynamic", backgroundId: "bg_copy", layout: "none", charSlots: [], schemes: [],
      dialogs: [{ id: "e1", speakerMode: "custom", speaker: "Aria", text: "You went left.", actions: [{ action: "jump_to_scene", value: "scene_1" }] }],
      optionsGroups: [],
    }],
    static: [],
    settings: { musicId: "bgm_theme", mainSceneId: "scene_1", builtInMC: true, mcName: "Hero", saveSystem: { autoEnabled: true, autoSecs: 10 } },
  };
  return {
    assetsJson: JSON.stringify({ game: "g_selftest", version: "1.2.3", meta, assets }),
    scenesJson: JSON.stringify({ game: "g_selftest", version: "1.2.3", meta, scenes, gui: [], variables: [] }),
  };
}

// ------------------------------------------------------------ the checks

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log("  ok  " + name); };
const acheck = async (name, fn) => { await fn(); passed++; console.log("  ok  " + name); };

export { makeZip, fixtureGame, makePng };

export async function buildFixture(keepDir) {
  const srv = await startServer();
  const base = "http://127.0.0.1:" + srv.address().port;
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "draco-selftest-"));
  const { assetsJson, scenesJson } = fixtureGame(base);
  const zipPath = path.join(tmp, "Self_Test_Story.zip");
  await fs.writeFile(zipPath, makeZip({ "Self_Test_Story_assets.json": assetsJson, "Self_Test_Story_scenes.json": scenesJson }));
  const out = keepDir ? path.resolve(keepDir) : path.join(tmp, "www");
  return { srv, base, tmp, zipPath, out };
}

async function main() {
  const keepIdx = process.argv.indexOf("--keep");
  const keepDir = keepIdx > 0 ? process.argv[keepIdx + 1] : null;
  const { srv, base, tmp, zipPath, out } = await buildFixture(keepDir);
  const quiet = () => {};
  try {
    console.log("zip reader");
    const entries = readZip(await fs.readFile(zipPath));
    check("finds both JSON files", () => assert.deepEqual(entries.map((e) => e.name).sort(), ["Self_Test_Story_assets.json", "Self_Test_Story_scenes.json"]));
    check("reports the unpacked size of each entry", () => assert.ok(entries.every((e) => e.size > 100)));
    check("refuses an entry that unpacks larger than the limit (zip bomb guard)", () => {
      const tiny = readZip(makeZip({ "bomb.json": " ".repeat(5000) }), { maxEntryBytes: 1000 });
      assert.throws(() => tiny[0].read(), /larger than/);
    });

    console.log("private network guard");
    check("private, loopback, link-local and metadata addresses are blocked", () => {
      for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
        "::1", "::", "fe80::1", "fd00::1", "fc00::abcd", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "2002:7f00:1::1", "2001:db8::1", "not-an-ip"]) {
        assert.equal(isPrivateAddress(ip), true, ip + " should be blocked");
      }
    });
    check("ordinary public addresses are allowed", () => {
      for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "192.169.0.1", "100.128.0.1", "2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8"]) {
        assert.equal(isPrivateAddress(ip), false, ip + " should be allowed");
      }
    });
    const guarded = await prepareGame({ zip: zipPath, out: path.join(tmp, "guarded"), log: quiet, retries: 1 });
    check("a game that links to localhost cannot import it (default settings)", () => {
      assert.equal(guarded.ok, false);
      assert.equal(guarded.counts.imported, 0);
      assert.ok(guarded.failed.length > 0 && guarded.failed.every((x) => /blocked/.test(x.reason)), JSON.stringify(guarded.failed.slice(0, 2)));
    });

    console.log("size limits");
    await assert.rejects(prepareGame({ zip: zipPath, out: path.join(tmp, "toomany"), log: quiet, maxUrls: 2, allowPrivateHosts: true }), /limit is 2/);
    passed++; console.log("  ok  refuses a game that links to too many remote files");
    const capped = await prepareGame({ zip: zipPath, out: path.join(tmp, "capped"), log: quiet, retries: 1, maxTotalMb: 0.00001, allowPrivateHosts: true });
    check("stops importing once the total size limit is reached", () => {
      assert.equal(capped.ok, false);
      assert.ok(capped.failed.some((x) => /limit/.test(x.reason)));
    });

    console.log("strict mode (a 404 asset must fail the build)");
    const missingZip = path.join(tmp, "Missing.zip");
    const f = fixtureGame(base);
    await fs.writeFile(missingZip, makeZip({
      "m_assets.json": f.assetsJson.replace("/snd/theme", "/snd/does-not-exist"),
      "m_scenes.json": f.scenesJson,
    }));
    const strict = await prepareGame({ zip: missingZip, out: path.join(tmp, "strict"), log: quiet, retries: 2, allowPrivateHosts: true });
    check("reports ok=false", () => assert.equal(strict.ok, false));
    check("lists the dead URL", () => assert.ok(strict.failed.some((x) => x.url.endsWith("/snd/does-not-exist") && /404/.test(x.reason))));
    const lenient = await prepareGame({ zip: missingZip, out: path.join(tmp, "lenient"), log: quiet, retries: 2, allowMissing: true, allowPrivateHosts: true });
    check("allowMissing lets the build continue", () => assert.equal(lenient.ok, true));

    console.log("icon that needs converting (too small for Windows)");
    const smallZip = path.join(tmp, "Small.zip");
    await fs.writeFile(smallZip, makeZip({
      "s_assets.json": f.assetsJson.replaceAll("/img/icon.png", "/img/small.png"),
      "s_scenes.json": f.scenesJson.replaceAll("/img/icon.png", "/img/small.png"),
    }));
    const small = await prepareGame({ zip: smallZip, out: path.join(tmp, "small"), log: quiet, retries: 2, allowPrivateHosts: true });
    check("falls back to the default icon but asks for conversion", () => {
      assert.equal(small.nativeIcon.source, "fallback");
      assert.match(small.nativeIcon.convertFrom, /^assets\/[0-9a-f]{20}\.png$/);
    });

    console.log("Android package names");
    check("Java keywords and digits are made valid", () => {
      assert.equal(androidAppId("default"), "com.dracoengine.defaultgame");
      assert.equal(androidAppId("new"), "com.dracoengine.newgame");
      assert.equal(androidAppId("2048"), "com.dracoengine.g2048");
      assert.equal(androidAppId("bad-days"), "com.dracoengine.baddays");
      assert.equal(semverOf("v2.1"), "2.1.0");
      assert.equal(semverOf("beta"), "0.0.1");
    });

    console.log("full import");
    const r = await prepareGame({ zip: zipPath, out, log: quiet, retries: 3, force: !!keepDir, allowPrivateHosts: true });
    check("no failures (flaky 503 retried, redirect followed)", () => assert.equal(r.counts.failed, 0, JSON.stringify(r.failed)));
    check("octet-stream audio sniffed as wav", () => assert.ok(r.files.some((x) => x.type === "wav")));
    check("identical bytes deduplicated", () => assert.ok(r.counts.files < r.counts.imported));
    check("html page kept as a link, not imported", () => assert.equal(r.counts.keptAsLink, 1));

    const game = JSON.parse(await fs.readFile(path.join(out, "game.json"), "utf8"));
    const raw = JSON.stringify(game);
    check("title/version/id carried over", () => { assert.equal(game.title, "Self Test Story"); assert.equal(game.version, "1.2.3"); assert.equal(game.id, "g_selftest"); });
    check("pose, background, sound URLs now local", () => {
      assert.match(game.assets.characters[0].items[0].url, /^assets\/[0-9a-f]{20}\.png$/);
      assert.match(game.assets.backgrounds[0].url, /^assets\/[0-9a-f]{20}\.png$/);
      assert.match(game.assets.utils.sounds[0].url, /^assets\/[0-9a-f]{20}\.wav$/);
    });
    check("url(...) inside style code rewritten", () => assert.match(game.assets.backgrounds[2].styleCode, /url\('assets\/[0-9a-f]{20}\.png'\)/));
    check("icon + background localized", () => { assert.match(game.icon, /^assets\//); assert.match(game.background, /^assets\//); });
    await acheck("every referenced asset file exists on disk", async () => {
      const refs = [...new Set([...raw.matchAll(/assets\/[0-9a-f]{20}\.[a-z0-9]+/g)].map((m) => m[0]))];
      assert.ok(refs.length >= 4, "expected several local assets, got " + refs.length);
      for (const rel of refs) await fs.access(path.join(out, rel));
    });
    check("only the html page link (desc, dialog text, misc asset) is left remote", () => assert.deepEqual([...raw.matchAll(/http:\/\/127\.0\.0\.1:\d+\/[^"' )\\]*/g)].map((m) => m[0].replace(/^.*127\.0\.0\.1:\d+/, "")).sort(), ["/page", "/page", "/page"]));
    check("link inside dialog text left untouched", () => assert.ok(game.scenes.dynamic[0].dialogs[0].text.includes(base + "/page")));

    const html = await fs.readFile(path.join(out, "index.html"), "utf8");
    check("index.html placeholders filled", () => { assert.ok(!html.includes("__GAME_TITLE__")); assert.ok(html.includes("Self Test Story")); });
    check("PNG icon >= 256px used as native icon", () => { assert.equal(r.nativeIcon.source, "game"); assert.equal(r.nativeIcon.width, 256); });

    const report = JSON.parse(await fs.readFile(path.join(out, "build-report.json"), "utf8"));
    check("report written with Android app id", () => assert.equal(report.appId, "com.dracoengine.selftest" + "story"));
    await acheck("runtime copied (boot.js + player)", async () => {
      await fs.access(path.join(out, "boot.js"));
      await fs.access(path.join(out, "src/js/player.js"));
    });
    console.log(`\n${passed} checks passed`);
    if (keepDir) console.log("Built bundle kept in " + out + "\nFixture server base: " + base + " (stopped now)");
  } finally {
    srv.close();
    if (!keepDir) await fs.rm(tmp, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) main().catch((e) => { console.error("\nSELFTEST FAILED\n" + (e && e.stack ? e.stack : e)); process.exit(1); });
