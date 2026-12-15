// The cost watch's rules, on hand-made work: which budget a ratio uses, one
// warning per counter and top drawing, cache counters judged from the second
// tick; and the cap on blurs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CostWatch, MAX_SYMBOL_KEYS, budgetFor, emptyWork } from "../../src/gpu/renderer.js";
import type { Counter, Work } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { SketchUsageError } from "../../src/core/errors.js";

function work(counter: Counter, shares: readonly [string, number][]): Work {
  const w = emptyWork();
  const by = shares.map(([key, amount]) => ({ source: { key, label: `group "${key}"` }, amount }));
  return { ...w, totals: { ...w.totals, [counter]: by.reduce((n, s) => n + s.amount, 0) }, by: { ...w.by, [counter]: by } };
}

test("ratio 1 has its own budget; every other ratio is judged against ratio 2's", () => {
  assert.equal(budgetFor(1).ratio, 1);
  assert.equal(budgetFor(2).ratio, 2);
  assert.equal(budgetFor(1.5).ratio, 2);
  assert.equal(budgetFor(3).ratio, 2);
  assert.ok(budgetFor(2).limits.effectReads > budgetFor(1).limits.effectReads);
});

test("a counter warns once per top drawing, naming the top three and how many more", () => {
  const watch = new CostWatch("every tick");
  const over = work("effectPasses", [["a", 40], ["b", 40], ["c", 30], ["d", 5], ["e", 5]]);
  const [first, ...rest] = watch.check(over, { tick: 4, ratio: 3 });
  assert.deepEqual(rest, []);
  assert.match(first ?? "", /^slow tick 4: 120 effect passes, over the budget of 100 effect passes for ratio 2 \(judging ratio 3\)\. Most from group "a" \(40 effect passes\), group "b" \(40 effect passes\), group "c" \(30 effect passes\) and 2 more\. .* Inspected: every tick\.$/u);
  assert.deepEqual(watch.check(over, { tick: 5, ratio: 3 }), [], "the same counter and top drawing say it once");
  const [again] = watch.check(work("effectPasses", [["z", 120]]), { tick: 6, ratio: 3 });
  assert.match(again ?? "", /^slow tick 6: .* Later ticks over this budget are not reported\.$/u, "a new top drawing warns again, the last time");
  assert.deepEqual(watch.check(work("effectPasses", [["y", 120]]), { tick: 7, ratio: 3 }), [], "a counter warns at most twice");
});

test("brush preparations and symbol tiles are judged from the second tick watched", () => {
  const watch = new CostWatch("every tick");
  const cold = work("brushMisses", [["s", 500]]);
  assert.deepEqual(watch.check(cold, { tick: 0, ratio: 1 }), []);
  assert.equal(watch.check(cold, { tick: 1, ratio: 1 }).length, 1);
});

test("a blur, glow or shadow wider than 100 px is refused, naming a cheaper way", () => {
  const rec = new SceneRecorder({ width: 100, height: 100 });
  assert.throws(() => rec.record((d) => d.group({ effects: { glow: { blur: 150, color: "#fff" } } }, d.circle(50, 50, 10, { fill: "#000" }))), (e: unknown) => e instanceof SketchUsageError && /glow\.blur must be a number in 0\.\.100, got 150; for a wide soft haze, fill a shape with a radial gradient/u.test(e.message));
  assert.doesNotThrow(() => rec.record((d) => d.group({ effects: { shadow: { blur: 100, color: "#000" } } }, d.circle(50, 50, 10, { fill: "#000" }))));
});

test("a symbol's first paint is not judged; drawing it again is", () => {
  const watch = new CostWatch("every tick");
  const paint = (): Work => {
    const w = emptyWork();
    const share = { source: { key: 'symbol "map"', label: 'symbol "map"', symbol: "map" }, amount: 5e6 };
    return { ...w, totals: { ...w.totals, tileArea: 5e6 }, by: { ...w.by, tileArea: [share] } };
  };
  watch.check(emptyWork(), { tick: 0, ratio: 2 });
  assert.deepEqual(watch.check(paint(), { tick: 1, ratio: 2 }), [], "first drawn on tick 1: a one-off");
  assert.equal(watch.check(paint(), { tick: 2, ratio: 2 }).length, 1, "drawn again on tick 2: judged");
});

test("a symbol replayed inline (in a lit group, no tile drawn) is judged on every tick", () => {
  const watch = new CostWatch("every tick");
  const w = emptyWork();
  const glows = { source: { key: "badge glows", label: 'circle "glow" in symbol "badge"', symbol: "badge" }, amount: 120 };
  const lit = { ...w, totals: { ...w.totals, effectPasses: 120 }, by: { ...w.by, effectPasses: [glows] } };
  assert.equal(watch.check(lit, { tick: 0, ratio: 2 }).length, 1);
});

test("a run that paints too many symbol keys warns once, and stops remembering them", () => {
  const watch = new CostWatch("every tick");
  const said: string[] = [];
  for (let i = 0; i <= MAX_SYMBOL_KEYS + 20; i++) {
    const w = emptyWork();
    const share = { source: { key: `poster-${i}`, label: `symbol "poster-${i}"`, symbol: `poster-${i}` }, amount: 5e6 };
    said.push(...watch.check({ ...w, totals: { ...w.totals, tileArea: 5e6 }, by: { ...w.by, tileArea: [share] } }, { tick: i, ratio: 2 }));
  }
  // Keys past the cap are judged: each 5 M tile paint is over budget (two warnings at most for the counter).
  const keys = said.filter((m) => m.includes("different symbol keys"));
  assert.equal(keys.length, 1, said.join("\n"));
  assert.ok(said.some((m) => m.startsWith("slow tick 400: 5.0 M device pixels of symbol tiles redrawn")), said.join("\n"));
  assert.match(keys[0] ?? "", /^tick 400: this run has drawn more than 400 different symbol keys \(the latest "poster-400"\)/u);
});

test("a painted child drawn again inside a freshly keyed wrapper is judged, not exempted as the wrapper's first paint", () => {
  const watch = new CostWatch("every tick");
  const tile = (symbol: string): { source: { key: string; label: string; symbol: string }; amount: number } => ({ source: { key: `tile ${symbol}`, label: `symbol "${symbol}"`, symbol }, amount: 1e5 });
  watch.check(emptyWork(), { tick: 0, ratio: 2 });
  const w = emptyWork();
  // Tick 1: the child is painted (its first paint, exempt).
  watch.check({ ...w, by: { ...w.by, tileArea: [tile("child")] } }, { tick: 1, ratio: 2 });
  // Tick 2: a new wrapper's first paint, the child's 150 strokes prepared again inside it.
  const strokes = { source: { key: "child strokes", label: 'curve in symbol "child"', symbol: "child", symbols: ["wrap-2", "child"] }, amount: 150 };
  const said = watch.check({ ...w, totals: { ...w.totals, brushMisses: 150, tileArea: 2e5 }, by: { ...w.by, brushMisses: [strokes], tileArea: [tile("wrap-2"), tile("child")] } }, { tick: 2, ratio: 2 });
  assert.equal(said.filter((m) => m.includes("prepared afresh")).length, 1, said.join("\n"));
});

test("town-map's input redraw is measured without a frame warning, and real drawing limits still report", () => {
  const watch = new CostWatch("every frame");
  const tiles = work("tileArea", [["town", 1_800_000]]);
  const at = { tick: 13, ratio: 1, untimed: true, budgeted: false };
  watch.check(emptyWork(), { ...at, tick: 0 });
  assert.deepEqual(watch.check(tiles, at), []);
  assert.deepEqual(watch.check(work("effectPasses", [["spark", 500]]), at), []);
  const clipped = { ...tiles, clamped: [{ key: "sky", label: "sky" }] };
  assert.match(watch.check(clipped, at)[0] ?? "", /^input 13: the effects of sky reach past/u);
  assert.match(watch.check(tiles, { tick: 14, ratio: 1, budgeted: true })[0] ?? "", /^slow tick 14: 1.8 M device pixels of symbol tiles redrawn/u);
});
