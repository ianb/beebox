// cli sheet: chosen ticks of a run in one labeled grid.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { borrowedNote, captureFor, parseCrop, parseTickList, pickTicks, sheet } from "../../../src/headless/animation/sheet.js";

/** A run directory of 80 × 60 ticks, each one solid gray level per given tick number; `ticks` in the transcript when given. */
function runDir(...args: [captures: readonly number[], ticks?: number]): string {
  const [captures, ticks] = args;
  const dir = mkdtempSync(join(tmpdir(), "dapple-sheet-"));
  if (ticks !== undefined) writeFileSync(join(dir, "transcript.md"), `# dapple transcript\n\n- tick rate: 12\n- ticks: ${ticks}\n`);
  for (const n of captures) {
    const c = new Canvas(80, 60);
    const ctx = c.getContext("2d");
    ctx.fillStyle = `rgb(${n * 4}, 0, 255)`;
    ctx.fillRect(0, 0, 80, 60);
    ctx.fillStyle = "#00ff00";
    ctx.fillRect(60, 40, 20, 20);
    writeFileSync(join(dir, `tick-${String(n).padStart(4, "0")}.png`), c.encodeSync("png"));
  }
  return dir;
}

test("ticks: a given list, evenly spaced picks, or every capture when there are fewer", () => {
  assert.deepEqual(pickTicks({ ticks: [0, 24, 48], total: 60, captures: [0] }), [0, 24, 48]);
  assert.deepEqual(pickTicks({ total: 144, captures: Array.from({ length: 144 }, (_, i) => i) }), [0, 18, 36, 54, 72, 90, 108, 126]);
  assert.deepEqual(pickTicks({ count: 8, total: 3, captures: [0, 1, 2] }), [0, 1, 2]);
  assert.throws(() => pickTicks({ ticks: [5], total: 5, captures: [0] }), /tick 5 is past the run's last tick: it has 5 ticks/u);
  assert.throws(() => pickTicks({ count: 0, total: 5, captures: [0] }), /--count/u);
});

test("a sheet with borrowed ticks says why they lack a PNG and how to see each one", () => {
  assert.equal(borrowedNote([{ tick: 0, capture: 0 }, { tick: 30, capture: 30 }]), undefined);
  const note = borrowedNote([{ tick: 0, capture: 0 }, { tick: 32, capture: 30 }, { tick: 44, capture: 30 }]);
  assert.match(note ?? "", /^2 of 3 ticks have no PNG of their own/u);
  assert.match(note ?? "", /--every 1/u);
});

test("a tick shows the newest capture at or before it", () => {
  assert.equal(captureFor(48, [0, 30, 60]), 30);
  assert.equal(captureFor(60, [0, 30, 60]), 60);
  assert.throws(() => captureFor(3, [10]), /tick 3 has no capture/u);
});

test("crop and tick-list specs are checked", () => {
  assert.deepEqual(parseCrop("1,2,30,40"), { x: 1, y: 2, w: 30, h: 40 });
  assert.throws(() => parseCrop("1,2,0,4"), /--crop/u);
  assert.throws(() => parseCrop("1,2,3"), /--crop/u);
  assert.deepEqual(parseTickList("0, 24,48"), [0, 24, 48]);
  assert.throws(() => parseTickList("0,-1"), /--ticks/u);
  assert.throws(() => parseTickList("30,,60"), /--ticks/u, "a blank field is not tick 0");
  assert.throws(() => parseTickList(""), /--ticks/u);
  assert.throws(() => parseCrop(",2,10,10"), /--crop/u);
});

test("a sparse run gets a grid of its ticks, each cell from the capture it shows", async () => {
  const dir = runDir([0, 30, 60], 90);
  const out = join(dir, "sheet.png");
  const r = await sheet({ dir, out, ticks: [0, 48, 60, 89] });
  assert.deepEqual(r.cells, [{ tick: 0, capture: 0 }, { tick: 48, capture: 30 }, { tick: 60, capture: 60 }, { tick: 89, capture: 60 }]);
  // four cells: two columns, two rows of 80 × 60 at scale 1, 8 px gaps
  assert.deepEqual([r.width, r.height], [2 * 80 + 3 * 8, 2 * (22 + 60) + 3 * 8]);
  const img = await loadImage(out);
  const c = new Canvas(img.width, img.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const px = (x: number, y: number): number[] => [...ctx.getImageData(x, y, 1, 1).data];
  // the bottom-right corner of the second cell (tick 48) is that capture's green square; its body is capture 30's red level
  assert.deepEqual(px(8 + 80 + 8 + 70, 8 + 22 + 50), [0, 255, 0, 255]);
  assert.deepEqual(px(8 + 80 + 8 + 20, 8 + 22 + 5).slice(0, 3), [120, 0, 255], "the label sits above the image, not on it");
});

test("a crop shows the same region of each snapshot, and one outside the image is refused", async () => {
  const dir = runDir([0, 1]);
  const r = await sheet({ dir, out: join(dir, "s.png"), crop: { x: 60, y: 40, w: 20, h: 20 }, scale: 2 });
  assert.deepEqual([r.width, r.height, r.cells.length], [2 * 40 + 3 * 8, 22 + 40 + 2 * 8, 2]);
  await assert.rejects(sheet({ dir, out: join(dir, "t.png"), crop: { x: 75, y: 0, w: 10, h: 10 } }), /runs outside .*tick-0000\.png, which is 80x60/u);
  // a label wider than its crop widens the cell instead of running into the next one
  const sparse = runDir([0, 30], 90);
  const narrow = await sheet({ dir: sparse, out: join(sparse, "n.png"), ticks: [0, 48], crop: { x: 0, y: 0, w: 10, h: 10 } });
  assert.ok(narrow.width > 2 * 10 + 3 * 8, `cells widened for "48 ← 30": sheet is ${narrow.width} px`);
});

test("a failed run's sheet stops before the tick it failed on", async () => {
  const dir = runDir([0, 30], 90);
  writeFileSync(join(dir, "transcript.md"), "# dapple transcript\n\n- tick rate: 12\n- ticks: 90\n\ntick 35: error in draw: TypeError: x is undefined\n");
  const r = await sheet({ dir, out: join(dir, "s.png"), ticks: [34] });
  assert.deepEqual(r.cells, [{ tick: 34, capture: 30 }]);
  await assert.rejects(sheet({ dir, out: join(dir, "t.png"), ticks: [80] }), /the run failed at tick 35/u);
});

test("without a transcript, the run's length is its last capture + 1", async () => {
  const dir = runDir([0, 5]);
  await assert.rejects(sheet({ dir, out: join(dir, "s.png"), ticks: [6] }), /it has 6 ticks/u);
});
