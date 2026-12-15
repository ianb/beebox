// The split of a live SVG's body into layers (svg/layers.ts): where it splits,
// the runs of moving and still items, and the layers it makes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { el, LAYER } from "../../src/svg/el.js";
import { Heat, keysOf, layered, MAX_LAYERS, runsOf, splitPath } from "../../src/svg/layers.js";

const dots = (n: number) => Array.from({ length: n }, (_, i) => el("circle", { cx: String(i) }));

test("the split goes down through <g>s holding most of the drawing that each layer can repeat", () => {
  const inner = el("g", { opacity: LAYER, "clip-path": "url(#c)" }, dots(10));
  const cam = el("g", { transform: "matrix(2 0 0 2 0 0)" }, [el("path", { d: "M0 0" }), inner]);
  assert.deepEqual(splitPath([el("rect"), cam, el("text")]), [1, 1]);
  // A group with real opacity is one symbol, faded as a whole: not repeated.
  assert.deepEqual(splitPath([el("rect"), el("g", { opacity: "0.5" }, dots(10))]), []);
  // A clip without the layer opacity clips each child on its own: not repeated either.
  assert.deepEqual(splitPath([el("g", { "clip-path": "url(#c)" }, dots(10))]), []);
  // No <g> holds most of it.
  assert.deepEqual(splitPath([el("g", {}, dots(3)), ...dots(5)]), []);
});

test("runs alternate moving and still; too many, and the shortest still runs between moving ones move", () => {
  assert.deepEqual(runsOf([false, false, true, true, false]), [[0, 2], [2, 4], [4, 5]]);
  const hot = [false, true, false, true, false, false, true, false, false, false, true, false];
  const runs = runsOf(hot);
  assert.ok(runs.length <= MAX_LAYERS);
  assert.deepEqual(runs[0], [0, 1]);
  assert.deepEqual(runs.at(-1), [11, 12]);
  // Still covering the list, in order.
  for (const [i, r] of runs.entries()) assert.equal(r[0], runs[i - 1]?.[1] ?? 0);
  assert.equal(runs.at(-1)?.[1], hot.length);
});

test("layers repeat the path's <g>s; what lies beside the first has its own layers, what lies beside the others goes to the first layer or the last", () => {
  const clip = el("g", { opacity: LAYER, "clip-path": "url(#c)" }, [el("path"), ...dots(4), el("text")]);
  const cam = el("g", { transform: "translate(1 2)" }, [el("rect"), clip, el("line")]);
  const { layers, moves } = layered([el("rect"), cam, el("text")], [1, 1], [[0, 2], [2, 4], [4, 6]]);
  const show = (n: (typeof layers)[number][number]): string => (typeof n === "string" ? n : n.tag === "g" ? `g[${n.children.map(show).join(" ")}]` : n.tag);
  assert.deepEqual(layers.map((l) => l.map(show).join(" ")), ["rect", "g[rect g[path circle]]", "g[g[circle circle]]", "g[g[circle text] line]", "text"]);
  assert.deepEqual(moves, [false, true, true, true, false]);
});

test("an item moves after changing two frames running and holds still after about 20 unchanged", () => {
  const h = new Heat();
  const frame = (x: number): readonly boolean[] => h.update([], [el("rect"), el("circle", { cx: String(x) })]);
  assert.deepEqual(frame(0), [false, false]);
  assert.deepEqual(frame(1), [false, false], "one change is not moving");
  assert.deepEqual(frame(2), [false, true]);
  let hot: readonly boolean[] = [];
  for (let i = 0; i < 15; i++) hot = frame(2);
  assert.deepEqual(hot, [false, true], "still moving for a while");
  for (let i = 0; i < 15; i++) hot = frame(2);
  assert.deepEqual(hot, [false, false]);
});

test("items are followed by key: one coming in front does not make those after it move", () => {
  const h = new Heat();
  const use = (href: string): ReturnType<typeof el> => el("use", { href });
  const list = [use("#a"), use("#b"), el("circle", { r: "1" })];
  let hot: readonly boolean[] = [];
  for (let i = 0; i < 5; i++) hot = h.update([], i % 2 === 0 ? list : [use("#new"), ...list]);
  assert.ok(hot.every((x) => !x));
  assert.deepEqual(keysOf([use("#a"), el("g", { "data-name": "car" }), el("g", { "data-name": "car" }), el("rect")]), ["#a", "car", "car#1", undefined]);
});
