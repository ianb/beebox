// A point a person selected in a figure, in words: the pill's label, the
// position the agent reads, and the state line with every limit that makes a
// render differ from what was on screen (plan:figure-point-select).
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { figurePointLabel, figurePointPosition, figurePointSchema, figureStateWords } from "../../src/shared/figure-point.js";

const recording = { seed: 42, at: 240, exact: true, params: {}, inputs: [] };
const state = { timed: true, paused: false, params: { speed: 2, label: "low\ntide" }, recording, ownModule: false, tooLong: null };

void test("A named drawing is in the label and, with what holds it, in the position", (t) => {
  const place = { x: 300, y: 200, width: 640, height: 400, tapError: null };
  t.check(figurePointLabel("Orbit", ["moon", "planets"]), "Point in Orbit, on moon");
  t.check(figurePointLabel("Orbit", []), "Point in Orbit");
  t.check(figurePointPosition({ ...place, targets: ["moon", "planets"] }), "point 300,200 in a 640×400 figure; on moon, inside planets");
  t.check(figurePointPosition({ ...place, targets: [] }), "point 300,200 in a 640×400 figure");
  t.check(figurePointPosition({ ...place, tapError: 26, targets: ["moon"] }), "point 300,200 in a 640×400 figure (a finger tap: may be off by about 26); on moon");
  t.end();
});

void test("The state line gives the tick, params on one line and the seed", (t) => {
  t.check(figureStateWords(state), "tick 240, playing; speed=2, label=low tide; seed 42");
  t.check(figureStateWords({ ...state, paused: true, params: { note: "x".repeat(200) } }), `tick 240, paused; note=${"x".repeat(79)}…; seed 42`);
  // A figure with no time has no tick to name; its position is its input count.
  t.check(figureStateWords({ ...state, timed: false, params: {}, recording: { ...recording, at: 1 } }), "after 1 input; seed 42");
  t.end();
});

void test("The state line says what makes the render differ, or that there is none", (t) => {
  t.check(figureStateWords({ ...state, params: {}, ownModule: true, recording: { ...recording, exact: false } }), "tick 240, playing; seed 42; the render may be one tick later than what was on screen; the figure's code builds it for this embed, so the render may differ");
  t.check(figureStateWords({ ...state, params: {}, tooLong: 3 * 1024 * 1024 }), "tick 240, playing; seed 42; cannot be rendered again: the recording of what was done to the figure is too long to keep (3,072 KB)");
  t.end();
});

// Swift leaves a nil field out of its JSON.
void test("An absent host and state file read as null", (t) => {
  const bare = { x: 1, y: 2, width: 3, height: 4, targets: [], embed: "", state: "s" };
  t.check(figurePointSchema.parse(bare), { ...bare, tapError: null, host: null, stateFile: null });
  t.check(figurePointSchema.parse({ ...bare, host: { position: "p" } }), { ...bare, tapError: null, host: { ref: null, position: "p" }, stateFile: null });
  t.end();
});
