import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { writePiecePage } from "../../site/piece-build.js";
import { tmpDir } from "../helpers.js";

test("gallery soundtracks stay with their figure and cannot link out of assets", async () => {
  const dir = tmpDir();
  const gallery = tmpDir();
  const sketch = join(dir, "figure.ts");
  writeFileSync(sketch, "export const size = { width: 100, height: 100 };");
  mkdirSync(join(dir, "assets"));
  const piece = {
    slug: "ride", title: "Ride", description: "A test drive", sketch, fill: false,
    fullPage: undefined, about: undefined, prev: undefined, next: undefined,
  };
  const manifest = (src: string): void => {
    writeFileSync(join(dir, "dapple.json"), JSON.stringify({ presentation: { soundtrack: { src, title: "Song" } } }));
  };
  manifest("assets/music.mp3");
  writeFileSync(join(dir, "assets/music.mp3"), "track bytes");
  await writePiecePage(piece, gallery);
  assert.equal(readFileSync(join(gallery, "ride/assets/music.mp3"), "utf8"), "track bytes");
  assert.match(readFileSync(join(gallery, "ride.html"), "utf8"), /ride\/assets\/music\.mp3/u);

  manifest("assets/outside.mp3");
  symlinkSync(sketch, join(dir, "assets/outside.mp3"));
  await assert.rejects(writePiecePage(piece, gallery), /must stay inside/u);
});
