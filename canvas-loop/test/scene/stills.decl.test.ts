// The `stills` export check (plan:canvas-loop-tiles, Track 1): each refusal by
// its text, the default scale, and the shared loader refusing what it refuses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readStillsExport, stillTexels } from "../../src/scene/stills/decl.js";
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

test("each side × scale is at most 8192 texels", () => {
  assert.ok("stills" in readStillsExport({ ground: { width: 2048, height: 4096, scale: 2, draw } }));
  assert.match(problem({ ground: { width: 960, height: 4097, draw } }), /its image would be 1920×8194 texels \(width and height × scale 2\); each side may be at most 8192: lower scale or split the still/u);
  assert.deepEqual(stillTexels({ width: 100.2, height: 3, scale: 2 }), { width: 201, height: 6 });
});

test("the shared loader refuses a bad stills export, and the browser's coercion keeps a good one", () => {
  const base = { init: () => ({}), update: (m: object) => m, draw };
  assert.throws(() => toTeaModule({ ...base, stills: { Ground: { width: 1, height: 1, draw } } }), /canvas-loop: stills\["Ground"\]: a still's name/u);
  assert.equal(toTeaModule(base).stills, undefined);
  assert.deepEqual(coerceModule({ ...base, stills: { ground: { width: 4, height: 3, draw } } }).stills, { ground: { width: 4, height: 3, scale: 2, draw } });
});
