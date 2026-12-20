import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import Sharp from "sharp";

const root = fileURLToPath(new URL("../../", import.meta.url));
test("paper tools run from a work directory, preserve white eyes and export registered frames", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "dapple-paper-"));
  // Node handles TypeScript under node_modules differently than source in a checkout.
  const pkg = join(cwd, "node_modules/@ianb/dapple");
  mkdirSync(pkg, { recursive: true });
  for (const path of ["package.json", "for-agents/art.mjs", "for-agents/art"]) {
    cpSync(join(root, path), join(pkg, path), { recursive: true });
  }
  symlinkSync(join(root, "node_modules"), join(pkg, "node_modules"), "dir");
  const tool = join(pkg, "for-agents/art.mjs");
  const run = (...args: string[]) => execFileSync(process.execPath, [tool, ...args], { cwd });
  for (const [name, left] of [
    ["a", 10],
    ["b", 22],
  ] as const) {
    const pixels = Buffer.alloc(60 * 60 * 3, 255);
    for (let y = 10; y < 50; y++)
      for (let x = left; x < left + 24; x++) {
        if (x > left + 5 && x < left + 18 && y > 20 && y < 35) continue;
        pixels.fill(0, (y * 60 + x) * 3, (y * 60 + x + 1) * 3);
      }
    await Sharp(pixels, { raw: { width: 60, height: 60, channels: 3 } })
      .png()
      .toFile(join(cwd, name + ".png"));
  }
  run("frames", "still", "a.png", "--fixed");
  run("frames", "holes", "a.png", "--fixed", "--holes");
  const base = join(cwd, "out/frames");
  for (const key of ["still", "holes"]) {
    const { data, info } = await Sharp(join(base, key, "frame-0.png"))
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(data[3], 0);
    assert.equal(
      data[(Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * 4 + 3],
      key === "still" ? 255 : 0,
    );
  }
  run("frames", "pair", "a.png", "b.png");
  const html = readFileSync(join(base, "pair/index.html"), "utf8");
  assert.match(html, /frame-1\.png/);
  assert.doesNotMatch(html, /\/\*DATA\*\//);
  assert.deepEqual(readFileSync(join(base, "pair/frame-0.png")), readFileSync(join(base, "pair/frame-1.png")));
});
