import assert from "node:assert/strict";
import { test } from "node:test";
import { regions, type Region } from "@ianb/dapple/regions";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

const canvas = { width: 100, height: 100 };
const box = { x: 0, y: 0, w: 20, h: 20 };
const camera = { view: box, scale: 1 };
const house: Region = { key: "house", cullBox: box, draw: (d) => d.rect(0, 0, 20, 20, { fill: "red" }) };
const windowArt = { ...house, key: "window", minWidthPx: 40 };

test("offscreen and small details do no work, including under audit", () => {
  let calls = 0;
  const detail = { key: "tiny", minWidthPx: 20, cullBox: { ...box, w: 2 }, draw: () => { calls++; return null; } };
  const layer = regions({ key: "town" }, [{ ...house, referenceWidth: 10, details: [detail] }]);
  const rec = new SceneRecorder(canvas, { audit: true });
  const at = (scale: number, x: number) => rec.record((d) => layer(d, { view: { ...box, x }, scale }));
  assert.equal(at(20, 21).symbols.length, 0);
  assert.equal(at(1.99, 0).symbols.length, 1);
  assert.equal(at(2, 3).symbols.length, 0);
  assert.equal(calls, 0);
  assert.equal(at(2, 2).symbols.length, 1); // touching counts
  assert.equal(calls, 1);
});

test("the camera and fade change placement only, dependencies version both symbols", () => {
  const layer = regions<[string]>({ key: "town" }, [{
    ...house, draw: (d, fill) => d.circle(10, 10, 10, { fill }), details: [{ ...windowArt, fadeOverPx: 20 }],
  }]);
  const rec = new SceneRecorder(canvas);
  const at = (scale: number, fill: string) => rec.record((d) => layer(d, { ...camera, scale, use: { opacity: 0.6 } }, fill));
  assert.equal(at(2, "red").symbols.length, 1);
  const half = at(2.5, "red");
  assert.equal(half.symbols.length, 1);
  const node = half.scene.children[1];
  assert.ok(node?.kind === "use");
  assert.equal(node.opacity, 0.3);
  assert.equal(at(3, "red").symbols.length, 0);
  assert.equal(at(3, "blue").symbols.length, 2);
  assert.equal(at(1, "red").symbols.length, 0);
  assert.equal(at(4, "red").symbols.length, 0);
});

test("grouping and spatial search preserve occlusion, even with disjoint neighbors and overlapping detail", () => {
  const far = Array.from({ length: 10 }, (_, i) => ({ ...house, key: String(i), cullBox: { ...box, x: (10 - i) * 100 }, draw: () => null }));
  const layer = regions({ key: "town", maxSpan: 50 }, [
    { ...house, key: "behind" }, ...far, { ...house, details: [windowArt] }, { ...house, key: "tree" },
  ]);
  const rec = new SceneRecorder(canvas);
  const keys = (view: typeof box) => rec.record((d) => layer(d, { view, scale: 2 })).scene.children.map((n) => n.kind === "use" && [n.symbol.key, ...(n.symbol.deps ?? [])]);
  const base = (key: string) => ["regions:town", JSON.stringify([key])];
  const order = [base("behind"), base("house"), ["detail:town", "house", "window"], base("tree")];
  assert.deepEqual(keys(box), order);
  assert.deepEqual(keys({ ...box, w: 1100 }), [order[0], ...far.map((r) => base(r.key)), ...order.slice(1)]);
});

test("audit checks each member and detail against its own ink, including the stroke", () => {
  const small = { ...box, w: 5 };
  const layer = regions({ key: "town", maxSpan: 50 }, [
    { ...house, key: "bad", cullBox: small }, house,
    { ...house, key: "shop", details: [{ ...windowArt, draw: (d) => d.circle(10, 10, 10, { stroke: "red", strokeWidth: 2 }) }] },
  ]);
  const at = (audit: boolean) => new SceneRecorder(canvas, { audit }).record((d) => layer(d, { ...camera, scale: 2 }));
  const { warnings, symbols } = at(true);
  assert.equal(symbols.length, 3);
  assert.equal(warnings.length, 2);
  assert.match(warnings.join(" "), /bad.*outside/u);
  assert.match(warnings.join(" "), /window.*outside/u);
  assert.deepEqual(at(false).warnings, []);
});

test("invalid declarations fail early, even for unvisited detail", () => {
  const build = (r: Region) => regions({ key: "town" }, [r]);
  assert.throws(() => regions({ key: "town" }, [house, house]), /unique/u);
  assert.throws(() => build({ ...house, details: [windowArt, windowArt] }), /unique/u);
  assert.throws(() => build({ ...house, cullBox: { ...box, y: Infinity } }), /coordinates/u);
  assert.throws(() => build({ ...house, referenceWidth: -1 }), /referenceWidth/u);
  assert.throws(() => build({ ...house, details: [{ ...windowArt, cullBox: { ...box, x: 1 } }] }), /outside/u);
  for (const minWidthPx of [0, -1, NaN, Infinity]) {
    assert.throws(() => build({ ...house, details: [{ ...windowArt, minWidthPx }] }), /minWidthPx/u);
    assert.throws(() => build({ ...house, details: [{ ...windowArt, fadeOverPx: minWidthPx }] }), /fadeOverPx/u);
  }
  assert.throws(() => new SceneRecorder(canvas).record((d) => build(house)(d, { ...camera, scale: 0 })), /scale/u);
});

test("batch identity is unambiguous even with punctuation in region keys", () => {
  const items = ["a,b", "c", "a", "b,c"].map((key, i) => ({
    ...house, key, cullBox: { ...box, x: i < 2 ? 0 : 100 },
  }));
  const layer = regions({ key: "town", maxSpan: 40 }, items);
  const rec = new SceneRecorder(canvas);
  const paint = () => rec.record((d) => layer(d, { ...camera, view: { ...box, w: 120 } }));
  assert.equal(paint().symbols.length, 2);
  assert.equal(paint().symbols.length, 0);
});

test("a group may cross disjoint boxes but must stop at an intervening overlap", () => {
  const back = { ...house, key: "back" };
  const front = { ...house, key: "front" };
  const count = (x: number) => {
    const between = { ...house, key: "wide", cullBox: { ...box, x, w: 100 }, draw: () => null };
    const layer = regions({ key: "town", maxSpan: 40 }, [back, between, front]);
    return new SceneRecorder(canvas).record((d) => layer(d, { view: { ...box, w: 200 }, scale: 1 })).symbols.length;
  };
  assert.equal(count(21), 2);
  assert.equal(count(20), 3);
  assert.equal(count(10), 3);
});

test("layer names are unique per recorder, repeated placements of one declaration are allowed", () => {
  const a = regions({ key: "town" }, [house]);
  const b = regions({ key: "town" }, [{ ...house, draw: (d) => d.circle(5, 5, 4, { fill: "blue" }) }]);
  const rec = new SceneRecorder(canvas);
  assert.equal(rec.record((d) => [a(d, camera), a(d, camera)]).symbols.length, 1);
  assert.throws(() => rec.record((d) => b(d, camera)), /town.*unique/);
  assert.throws(() => new SceneRecorder(canvas).record((d) => [a(d, camera), b(d, camera)]), /town.*unique/);
  assert.equal(new SceneRecorder(canvas).record((d) => b(d, camera)).symbols.length, 1);
});

test("ordinary symbols cannot claim generated region and detail keys", () => {
  for (const key of ["regions:town", "detail:town"]) {
    assert.throws(() => new SceneRecorder(canvas).record((d) => d.use(d.symbol({ key }, () => []), 0, 0)), /regions.*another key/);
  }
});

test("audit warns once about opacity on a shared batch", () => {
  const a = regions({ key: "town", maxSpan: 60 }, [house, { ...house, key: "other" }]);
  const rec = new SceneRecorder(canvas, { audit: true });
  const frame = () => rec.record((d) => a(d, { ...camera, use: { opacity: .5 } }));
  assert.match(frame().warnings.join(" "), /maxSpan.*opacity/);
  assert.deepEqual(frame().warnings, []);
});

test("MIGRATION-HINT an old camera option cannot silently lose its opacity", () => {
  const layer = regions({ key: "town" }, [house]);
  const old = { ...camera, place: { opacity: 0.5 } };
  assert.throws(() => new SceneRecorder(canvas).record((d) => layer(d, old)), /place was renamed to use/u);
});

test("MIGRATION-HINT retired region and detail fields name their replacements", () => {
  const build = (r: Region) => regions({ key: "town" }, [r]);
  const old = { ...house, box };
  const narrow = { ...house, width: 2 };
  assert.throws(() => build(old), /box was renamed to cullBox/u);
  assert.throws(() => build(narrow), /width was renamed to referenceWidth/u);
  for (const [field, next] of [["box", "cullBox"], ["minPx", "minWidthPx"], ["fadePx", "fadeOverPx"]] as const) {
    const detail = { ...windowArt, [field]: 2 };
    assert.throws(() => build({ ...house, details: [detail] }), (e: unknown) => e instanceof Error && e.message.includes(`${field} was renamed to ${next}`));
  }
});
