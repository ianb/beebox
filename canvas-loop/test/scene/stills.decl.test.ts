// The `stills` export check (plan:canvas-loop-tiles, Track 1): each refusal by
// its text, the default scale, and the shared loader refusing what it refuses;
// a still's levels and tile rectangles (plan:canvas-loop-tiles-phase2.subplan).
import assert from "node:assert/strict";
import { test } from "node:test";
import { TILE, readStillsExport, stillLevels, stillTexels, tileRect } from "../../src/scene/stills/decl.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { coerceModule } from "../../src/browser/coerce-module.js";

const draw = (): null => null;
const problem = (raw: unknown): string => {
  const read = readStillsExport(raw);
  assert.ok("problem" in read, `accepted ${JSON.stringify(raw)}`);
  return read.problem;
};

test("no export is no stills; a declaration gets scale 2 by default and keeps a given one", () => {
  assert.deepEqual(readStillsExport(undefined), { stills: undefined });
  const read = readStillsExport({ ground: { width: 960, height: 1960, draw }, paper: { width: 800, height: 600, scale: 1.5, draw } });
  assert.ok("stills" in read);
  assert.deepEqual(read.stills, { ground: { width: 960, height: 1960, scale: 2, draw }, paper: { width: 800, height: 600, scale: 1.5, draw } });
});

test("each refusal names the still and the fix", () => {
  assert.match(problem([]), /the "stills" export must be an object of names to \{ width, height, scale\?, draw \}/u);
  assert.match(problem({ Ground: { width: 1, height: 1, draw } }), /stills\["Ground"\]: a still's name is lowercase letters, digits and dashes, starting with a letter/u);
  assert.match(problem({ "1st": { width: 1, height: 1, draw } }), /stills\["1st"\]: a still's name/u);
  assert.match(problem({ ground: null }), /stills\["ground"\] must be \{ width, height, scale\?, draw \}/u);
  assert.match(problem({ ground: { width: 1, height: 1, draw, deps: [] } }), /stills\["ground"\]: unknown field "deps" \(width, height, scale, draw\)/u);
  assert.match(problem({ ground: { width: 0, height: 1, draw } }), /stills\["ground"\]: width must be a finite number > 0, got 0/u);
  assert.match(problem({ ground: { width: 10, height: Number.NaN, draw } }), /height must be a finite number > 0, got NaN/u);
  assert.match(problem({ ground: { width: 10, height: 10, scale: -1, draw } }), /scale must be a finite number > 0, got -1/u);
  assert.match(problem({ ground: { width: 10, height: "10", draw } }), /height must be a finite number > 0, got 10/u);
  assert.match(problem({ ground: { width: 10, height: 10 } }), /stills\["ground"\]: draw must be a function draw\(v\)/u);
});

test("each side × scale is at most 16384 texels", () => {
  assert.ok("stills" in readStillsExport({ ground: { width: 4096, height: 8192, scale: 2, draw } }));
  assert.match(problem({ ground: { width: 960, height: 8193, draw } }), /its image would be 1920×16386 texels \(width and height × scale 2\); each side may be at most 16384: lower scale or split the still/u);
  assert.deepEqual(stillTexels({ width: 100.2, height: 3, scale: 2 }), { width: 201, height: 6 });
});

test("the shared loader refuses a bad stills export, and the browser's coercion keeps a good one", () => {
  const base = { init: () => ({}), update: (m: object) => m, draw };
  assert.throws(() => toTeaModule({ ...base, stills: { Ground: { width: 1, height: 1, draw } } }), /canvas-loop: stills\["Ground"\]: a still's name/u);
  assert.equal(toTeaModule(base).stills, undefined);
  assert.deepEqual(coerceModule({ ...base, stills: { ground: { width: 4, height: 3, draw } } }).stills, { ground: { width: 4, height: 3, scale: 2, draw } });
});

const brief = (decl: { width: number; height: number; scale: number }): string[] => stillLevels(decl).map((l) => `${String(l.k)}: ${String(l.width)}×${String(l.height)} @${String(l.scale)}, ${String(l.cols)}×${String(l.rows)}`);

test("stillLevels: one level for a still that fits a tile, halving down to one tile, the cap in six", () => {
  assert.equal(TILE, 512);
  assert.deepEqual(brief({ width: 300, height: 200, scale: 1 }), ["0: 300×200 @1, 1×1"]);
  assert.deepEqual(brief({ width: 256, height: 256, scale: 2 }), ["0: 512×512 @2, 1×1"], "exactly one tile is one level");
  // Taller than wide: the map's ground at scale 4.
  assert.deepEqual(brief({ width: 960, height: 1960, scale: 4 }), ["0: 3840×7840 @4, 8×16", "1: 1920×3920 @2, 4×8", "2: 960×1960 @1, 2×4", "3: 480×980 @0.5, 1×2", "4: 240×490 @0.25, 1×1"]);
  assert.deepEqual(brief({ width: 300, height: 200, scale: 2 }), ["0: 600×400 @2, 2×1", "1: 300×200 @1, 1×1"]);
  const cap = stillLevels({ width: 8192, height: 100, scale: 2 });
  assert.deepEqual([cap.length, cap.at(-1)?.width, cap.at(-1)?.height], [6, 512, 7]);
});

test("a fractional edge rounds each level's raster up; a level's raster is level 0's halved and rounded up", () => {
  assert.deepEqual(brief({ width: 1025, height: 10, scale: 1 }), ["0: 1025×10 @1, 3×1", "1: 513×5 @0.5, 2×1", "2: 257×3 @0.25, 1×1"]);
  for (const decl of [{ width: 100.3, height: 61.2, scale: 1.5 }, { width: 960, height: 1959.7, scale: 4 }, { width: 3, height: 7000, scale: 0.37 }]) {
    const top = stillTexels(decl);
    for (const l of stillLevels(decl)) assert.deepEqual([l.width, l.height], [Math.ceil(top.width / 2 ** l.k), Math.ceil(top.height / 2 ** l.k)]);
    assert.deepEqual(stillLevels({ ...top, scale: 1 }).map((l) => [l.width, l.height]), stillLevels(decl).map((l) => [l.width, l.height]), "the manifest's texel size gives the same rasters");
  }
});

test("tileRect: 512 across with one texel of overlap toward a neighbor, the edge tiles cut short", () => {
  const [level] = stillLevels({ width: 1025, height: 600, scale: 1 });
  assert.ok(level !== undefined);
  assert.deepEqual(tileRect(level, { col: 0, row: 0 }), { x: 0, y: 0, width: 513, height: 513 });
  assert.deepEqual(tileRect(level, { col: 1, row: 0 }), { x: 512, y: 0, width: 513, height: 513 });
  assert.deepEqual(tileRect(level, { col: 2, row: 0 }), { x: 1024, y: 0, width: 1, height: 513 }, "a one-texel last column");
  assert.deepEqual(tileRect(level, { col: 2, row: 1 }), { x: 1024, y: 512, width: 1, height: 88 });
  const [one] = stillLevels({ width: 300, height: 200, scale: 1 });
  assert.ok(one !== undefined);
  assert.deepEqual(tileRect(one, { col: 0, row: 0 }), { x: 0, y: 0, width: 300, height: 200 }, "no neighbor, no overlap");
});
