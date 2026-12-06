// cli sheet: chosen frames of a run in one labeled grid.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { borrowedNote, captureFor, parseCrop, parseFrameList, pickFrames, sheet } from "../../../src/headless/animation/sheet.js";

/** A run directory of 80 × 60 frames, each one solid gray level per given frame number; `frames` in the transcript when given. */
function runDir(...args: [captures: readonly number[], frames?: number]): string {
  const [captures, frames] = args;
  const dir = mkdtempSync(join(tmpdir(), "cl-sheet-"));
  if (frames !== undefined) writeFileSync(join(dir, "transcript.md"), `# canvas-loop transcript\n\n- fps: 12\n- frames: ${frames}\n`);
  for (const n of captures) {
    const c = new Canvas(80, 60);
    const ctx = c.getContext("2d");
    ctx.fillStyle = `rgb(${n * 4}, 0, 255)`;
    ctx.fillRect(0, 0, 80, 60);
    ctx.fillStyle = "#00ff00";
    ctx.fillRect(60, 40, 20, 20);
    writeFileSync(join(dir, `frame-${String(n).padStart(4, "0")}.png`), c.encodeSync("png"));
  }
  return dir;
}

test("frames: a given list, evenly spaced picks, or every capture when there are fewer", () => {
  assert.deepEqual(pickFrames({ frames: [0, 24, 48], total: 60, captures: [0] }), [0, 24, 48]);
  assert.deepEqual(pickFrames({ total: 144, captures: Array.from({ length: 144 }, (_, i) => i) }), [0, 18, 36, 54, 72, 90, 108, 126]);
  assert.deepEqual(pickFrames({ count: 8, total: 3, captures: [0, 1, 2] }), [0, 1, 2]);
  assert.throws(() => pickFrames({ frames: [5], total: 5, captures: [0] }), /frame 5 is past the run's last frame: it has 5 frames/u);
  assert.throws(() => pickFrames({ count: 0, total: 5, captures: [0] }), /--count/u);
});

test("a sheet with borrowed frames says why they lack a PNG and how to see each one", () => {
  assert.equal(borrowedNote([{ frame: 0, capture: 0 }, { frame: 30, capture: 30 }]), undefined);
  const note = borrowedNote([{ frame: 0, capture: 0 }, { frame: 32, capture: 30 }, { frame: 44, capture: 30 }]);
  assert.match(note ?? "", /^2 of 3 frames have no PNG of their own/u);
  assert.match(note ?? "", /--every 1/u);
});

test("a frame shows the newest capture at or before it", () => {
  assert.equal(captureFor(48, [0, 30, 60]), 30);
  assert.equal(captureFor(60, [0, 30, 60]), 60);
  assert.throws(() => captureFor(3, [10]), /frame 3 has no capture/u);
});

test("crop and frame-list specs are checked", () => {
  assert.deepEqual(parseCrop("1,2,30,40"), { x: 1, y: 2, w: 30, h: 40 });
  assert.throws(() => parseCrop("1,2,0,4"), /--crop/u);
  assert.throws(() => parseCrop("1,2,3"), /--crop/u);
  assert.deepEqual(parseFrameList("0, 24,48"), [0, 24, 48]);
  assert.throws(() => parseFrameList("0,-1"), /--frames/u);
  assert.throws(() => parseFrameList("30,,60"), /--frames/u, "a blank field is not frame 0");
  assert.throws(() => parseFrameList(""), /--frames/u);
  assert.throws(() => parseCrop(",2,10,10"), /--crop/u);
});

test("a sparse run gets a grid of its frames, each cell from the capture it shows", async () => {
  const dir = runDir([0, 30, 60], 90);
  const out = join(dir, "sheet.png");
  const r = await sheet({ dir, out, frames: [0, 48, 60, 89] });
  assert.deepEqual(r.cells, [{ frame: 0, capture: 0 }, { frame: 48, capture: 30 }, { frame: 60, capture: 60 }, { frame: 89, capture: 60 }]);
  // four cells: two columns, two rows of 80 × 60 at scale 1, 8 px gaps
  assert.deepEqual([r.width, r.height], [2 * 80 + 3 * 8, 2 * (22 + 60) + 3 * 8]);
  const img = await loadImage(out);
  const c = new Canvas(img.width, img.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const px = (x: number, y: number): number[] => [...ctx.getImageData(x, y, 1, 1).data];
  // the bottom-right corner of the second cell (frame 48) is that capture's green square; its body is capture 30's red level
  assert.deepEqual(px(8 + 80 + 8 + 70, 8 + 22 + 50), [0, 255, 0, 255]);
  assert.deepEqual(px(8 + 80 + 8 + 20, 8 + 22 + 5).slice(0, 3), [120, 0, 255], "the label sits above the image, not on it");
});

test("a crop shows the same region of each frame, and one outside the frame is refused", async () => {
  const dir = runDir([0, 1]);
  const r = await sheet({ dir, out: join(dir, "s.png"), crop: { x: 60, y: 40, w: 20, h: 20 }, scale: 2 });
  assert.deepEqual([r.width, r.height, r.cells.length], [2 * 40 + 3 * 8, 22 + 40 + 2 * 8, 2]);
  await assert.rejects(sheet({ dir, out: join(dir, "t.png"), crop: { x: 75, y: 0, w: 10, h: 10 } }), /runs outside .*frame-0000\.png, which is 80x60/u);
  // a label wider than its crop widens the cell instead of running into the next one
  const sparse = runDir([0, 30], 90);
  const narrow = await sheet({ dir: sparse, out: join(sparse, "n.png"), frames: [0, 48], crop: { x: 0, y: 0, w: 10, h: 10 } });
  assert.ok(narrow.width > 2 * 10 + 3 * 8, `cells widened for "48 ← 30": sheet is ${narrow.width} px`);
});

test("a failed run's sheet stops before the frame it failed on", async () => {
  const dir = runDir([0, 30], 90);
  writeFileSync(join(dir, "transcript.md"), "# canvas-loop transcript\n\n- fps: 12\n- frames: 90\n\nframe 35: error in draw: TypeError: x is undefined\n");
  const r = await sheet({ dir, out: join(dir, "s.png"), frames: [34] });
  assert.deepEqual(r.cells, [{ frame: 34, capture: 30 }]);
  await assert.rejects(sheet({ dir, out: join(dir, "t.png"), frames: [80] }), /the run failed at frame 35/u);
});

test("without a transcript, the run's length is its last capture + 1", async () => {
  const dir = runDir([0, 5]);
  await assert.rejects(sheet({ dir, out: join(dir, "s.png"), frames: [6] }), /it has 6 frames/u);
});
