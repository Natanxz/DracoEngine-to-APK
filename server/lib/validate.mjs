// Checks an uploaded game .zip before anything is sent to GitHub, using the very same reader and
// rules the build itself uses (tools/prepare-game.mjs), so a zip that passes here will also be
// understood by the build.

import { readZip, rebuildGame, collectUrls, slugify } from "../../tools/prepare-game.mjs";

// An error whose message is safe to show to the visitor.
export class UserError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "UserError";
    this.code = code;
    this.status = status;
  }
}

export function inspectZip(buf, { maxUrls = 3000, maxEntryBytes = 25 * 1024 * 1024, maxEntries = 500 } = {}) {
  if (!buf || buf.length < 22) throw new UserError("bad_zip", "That file is empty, so it can't be a game .zip.");
  if (buf.readUInt16LE(0) !== 0x4b50) throw new UserError("bad_zip", "That file isn't a .zip. Export your game with Download .zip in the editor.");
  try {
    const entries = readZip(buf, { maxEntryBytes });
    if (entries.length > maxEntries) throw new UserError("bad_zip", "That .zip holds too many files for a game export.");
    const game = rebuildGame(entries, "");
    const urls = collectUrls(game);
    if (urls.length > maxUrls) throw new UserError("too_many_links", `This game links to ${urls.length} images and sounds; the limit is ${maxUrls}.`);
    return { title: game.title, version: game.version, slug: slugify(game.title), urlCount: urls.length };
  } catch (e) {
    if (e instanceof UserError) throw e;
    const known = /^(The zip must hold|Not a valid zip|Corrupt zip|Unsupported zip|Zip entry)/.test((e && e.message) || "");
    throw new UserError("bad_zip", known ? e.message : "That .zip couldn't be read. Export the game again with Download .zip in the editor.");
  }
}
