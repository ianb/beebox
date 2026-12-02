// The under layer's tiles on the fake DOM (plan:canvas-loop-tiles-phase2.subplan,
// Track 2): per still, one container per level, coarsest first, each clipped
// to the declared rectangle; the coarsest level's tiles always attached and
// the zoom's level's tiles in view plus one of margin; at most 6 loads in
// flight, the coarsest first and then nearest the center; a pan drops queued
// loads that left the view; a failing tile stays out and warns once; a load
// that settles after teardown is ignored; a still switch keeps only the other
// still's coarsest level; hide drops queued loads; a failed tile is asked for
// again after a wait; shown tiles outside the view stay, up to a cap.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { StillsDecl } from "../../../src/core/tea.js";
import { UnderLayer } from "../../../src/browser/stills/layer.js";
import { KEEP_SEEN, TILE_RETRY_MS, tileClock } from "../../../src/browser/stills/tiles.js";
import { FakeElement, asHTMLCanvas, loadWith, settle } from "../../fake-dom.js";

const draw = (): null => null;
// 4000×2000 texels: levels 0..3 of 8×4, 4×2, 2×1 and 1×1 tiles.
const STILLS: StillsDecl = { big: { width: 2000, height: 1000, scale: 2, draw }, other: { width: 2000, height: 1000, scale: 2, draw } };

interface Held {
  readonly src: string;
  readonly resolve: () => void;
  readonly reject: (e: Error) => void;
}

/** Hold every image load until the test settles it; record what was requested, in order. */
function hold(): Held[] {
  const held: Held[] = [];
  loadWith(
    (img) =>
      new Promise<void>((resolve, reject) => {
        held.push({ src: String(Reflect.get(img, "src")), resolve, reject });
      }),
  );
  return held;
}

afterEach(() => loadWith(undefined));

function setup(box: { width: number; height: number }): { stage: FakeElement; layer: UnderLayer; show: (a: { still?: string; s: number; x?: number; y?: number }) => void } {
  const stage = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  Object.assign(canvas, { clientWidth: box.width, clientHeight: box.height, offsetWidth: box.width, offsetHeight: box.height });
  stage.append(canvas);
  const layer = UnderLayer.of(asHTMLCanvas(canvas), { stills: STILLS, images: { big: { tiles: "/t/big/" }, other: { tiles: "/t/other/" } } }) ?? assert.fail("no layer");
  const show = (a: { still?: string; s: number; x?: number; y?: number }): void => {
    layer.submitted({ still: a.still ?? "big", matrix: [a.s, 0, 0, a.s, a.x ?? 0, a.y ?? 0], multiply: undefined, background: undefined, width: box.width, height: box.height, ratio: 1 });
  };
  return { stage, layer, show };
}

/** Each level container of a still, by `data-level`: whether it shows, and its attached tiles as `col-row` (`*` marks one still hidden). */
function levels(stage: FakeElement, still: number): Record<string, string> {
  const wrapper = stage.children[0]?.children[still] ?? assert.fail("no still");
  const out: Record<string, string> = {};
  for (const level of wrapper.children) {
    const tiles = level.children.map((img) => `${/(\d+-\d+)\.webp$/u.exec(String(Reflect.get(img, "src") ?? ""))?.[1] ?? `@${String(img.style["left"])},${String(img.style["top"])}`}${Reflect.get(img, "hidden") === true ? "*" : ""}`);
    out[level.getAttribute("data-level") ?? "?"] = `${Reflect.get(level, "hidden") === true ? "hidden" : "shown"}: ${tiles.join(" ")}`;
  }
  return out;
}

test("zoomed in: the coarsest level beneath and level 0's tiles in view plus a margin; zoomed out: the coarsest level alone", async () => {
  const { stage, layer, show } = setup({ width: 120, height: 80 });
  show({ s: 2 });
  await settle();
  const wrapper = stage.children[0]?.children[0];
  assert.ok(wrapper !== undefined);
  assert.deepEqual(wrapper.children.map((l) => [l.getAttribute("data-level"), l.style["width"], l.style["height"]]), [["3", "500px", "250px"], ["2", "1000px", "500px"], ["1", "2000px", "1000px"], ["0", "4000px", "2000px"]]);
  // 2 device px per unit is level 0's own scale: the 120×80 box covers tile (0, 0); the margin adds (1, 0), (0, 1), (1, 1).
  assert.deepEqual(levels(stage, 0), { 3: "shown: 0-0", 2: "hidden: ", 1: "hidden: ", 0: "shown: 0-0 1-0 0-1 1-1" });
  const tile = wrapper.children[3]?.children[1];
  assert.deepEqual([tile?.style["left"], tile?.style["top"], tile?.style["width"], tile?.style["height"], Reflect.get(tile ?? {}, "src")], ["512px", "0px", "513px", "513px", "/t/big/0/1-0.webp"]);
  assert.equal(wrapper.children[3]?.style["transform"], "translate(0px, 0px) scale(1, 1)");
  assert.equal(wrapper.children[0]?.style["transform"], "translate(0px, 0px) scale(8, 8)");
  // A quarter of the size: 0.5 device px per unit, nearest level 2 (0.5 texels per unit); its tiles hide until loaded. Level 0's shown tiles stay, hidden with their level, for a zoom back.
  show({ s: 0.5 });
  assert.deepEqual(levels(stage, 0), { 3: "shown: 0-0", 2: "shown: 0-0* 1-0*", 1: "hidden: ", 0: "hidden: 0-0 1-0 0-1 1-1" });
  show({ s: 0.2 });
  assert.deepEqual(levels(stage, 0), { 3: "shown: 0-0", 2: "hidden: ", 1: "hidden: ", 0: "hidden: 0-0 1-0 0-1 1-1" }, "level 2's unloaded tiles are dropped");
  show({ s: 2 });
  assert.deepEqual(levels(stage, 0)["0"], "shown: 0-0 1-0 0-1 1-1", "zoomed back: shown at once");
  layer.remove();
});

test("at most 6 loads at a time, the coarsest level first and then nearest the center; a pan drops queued loads that left the view", async () => {
  const held = hold();
  const { stage, layer, show } = setup({ width: 1200, height: 800 });
  // Level 0 at 1 texel per CSS px, panned to texel (100, 50): the view covers cols 0..2, rows 0..1, the margin to col 3, row 2.
  show({ s: 2, x: -100, y: -50 });
  await settle();
  assert.deepEqual(held.map((h) => h.src), ["/t/big/3/0-0.webp", "/t/big/0/1-0.webp", "/t/big/0/1-1.webp", "/t/big/0/0-0.webp", "/t/big/0/0-1.webp", "/t/big/0/2-0.webp"]);
  assert.equal(levels(stage, 0)["0"]?.split(" ").length, 1 + 4 * 3, "12 tiles attached, hidden until loaded");
  for (const h of held.splice(0, 2)) h.resolve();
  await settle();
  assert.equal(held.length, 4 + 2, "two settled, two more requested");
  assert.equal(levels(stage, 0)["3"], "shown: 0-0");
  // Pan right to texel 1400: the view covers cols 2..5, with the margin 1..6. Column 0's queued tiles are dropped, never requested; the rest go nearest the new center (texel 2000, 450) first.
  show({ s: 2, x: -1400, y: -50 });
  for (const h of held.splice(0)) h.resolve();
  await settle();
  const requested = held.map((h) => h.src);
  assert.equal(requested[0], "/t/big/0/3-0.webp");
  assert.ok(requested.length === 6 && requested.every((src) => /\/0\/[1-6]-[0-2]\.webp$/u.test(src)), `only the new view's tiles: ${requested.join(", ")}`);
  assert.equal(levels(stage, 0)["0"]?.split(" ").length, 1 + 6 * 3);
  layer.remove();
});

test("a failing tile stays out, the coarser level shows there, and the console warns once per still; it is asked for again after 3 s, then 30 s, then never", async () => {
  const now = tileClock.now;
  let clock = 0;
  tileClock.now = () => clock;
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => void warned.push(String(args[0]));
  let asked = 0;
  loadWith(async (img) => {
    asked++;
    if (/\/0\/(1-0|0-1)\.webp$/u.test(String(Reflect.get(img, "src")))) throw new Error("404");
  });
  const { stage, layer, show } = setup({ width: 120, height: 80 });
  show({ s: 2 });
  await settle();
  console.warn = warn;
  assert.deepEqual(levels(stage, 0), { 3: "shown: 0-0", 2: "hidden: ", 1: "hidden: ", 0: "shown: 0-0 1-1" });
  assert.deepEqual(warned, ['canvas-loop: still "big": tile /t/big/0/1-0.webp did not load; a coarser level shows there until it is asked for again (later failures of this still are not reported)']);
  assert.equal(asked, 5);
  const frame = async (): Promise<void> => {
    show({ s: 2, x: -1 });
    await settle();
  };
  clock = TILE_RETRY_MS[0] - 1;
  await frame();
  assert.equal(asked, 5, "not yet");
  clock = TILE_RETRY_MS[0];
  await frame();
  assert.equal(asked, 7, "both failed tiles asked for again");
  clock += TILE_RETRY_MS[1];
  await frame();
  assert.equal(asked, 9, "and once more");
  clock += 1e9;
  await frame();
  assert.equal(asked, 9, "then never");
  assert.equal(warned.length, 1);
  tileClock.now = now;
  layer.remove();
});

test("a load that settles after teardown is ignored", async () => {
  const held = hold();
  const { stage, layer, show } = setup({ width: 120, height: 80 });
  show({ s: 2 });
  await settle();
  const wrapper = stage.children[0]?.children[0];
  layer.remove();
  for (const h of held.splice(0)) h.resolve();
  await settle();
  assert.equal(held.length, 0, "nothing more is requested");
  assert.ok(wrapper?.children.every((l) => l.children.every((img) => Reflect.get(img, "hidden") === true)), "no tile shows");
  assert.deepEqual(stage.children.map((c) => c.tagName), ["canvas"]);
});

test("a still switch keeps only the other still's coarsest level; hide drops queued loads until the next frame", async () => {
  const held = hold();
  const { stage, layer, show } = setup({ width: 1200, height: 800 });
  show({ s: 2 });
  await settle();
  assert.equal(held.length, 6);
  layer.hide();
  for (const h of held.splice(0)) h.resolve();
  await settle();
  assert.equal(held.length, 0, "hidden: the queue is dropped");
  show({ s: 2 });
  await settle();
  assert.equal(held.length, 6, "shown again: the rest are requested");
  for (const h of held.splice(0)) h.resolve();
  await settle();
  show({ still: "other", s: 2 });
  await settle();
  // The layer's stills: "other" was prepended, so it is first now.
  assert.deepEqual(levels(stage, 1), { 3: "shown: 0-0", 2: "hidden: ", 1: "hidden: ", 0: "hidden: " });
  assert.equal(Reflect.get(stage.children[0]?.children[1] ?? {}, "hidden"), true);
  assert.notEqual(Reflect.get(stage.children[0]?.children[0] ?? {}, "hidden"), true);
  layer.remove();
});

test("a still switched away from drops its unfinished coarse tile: a late failure is not remembered, and switching back asks for it again", async () => {
  const held = hold();
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => void warned.push(String(args[0]));
  const { layer, show } = setup({ width: 120, height: 80 });
  show({ s: 0.2 });
  await settle();
  assert.deepEqual(held.map((h) => h.src), ["/t/big/3/0-0.webp"]);
  show({ still: "other", s: 0.2 });
  for (const h of held.splice(0, 1)) h.reject(new Error("404"));
  await settle();
  assert.deepEqual(warned, [], "a dropped tile's failure is not reported");
  show({ s: 0.2 });
  await settle();
  console.warn = warn;
  assert.deepEqual(held.map((h) => h.src), ["/t/other/3/0-0.webp", "/t/big/3/0-0.webp"]);
  layer.remove();
});

test("a finer level stays hidden until the coarsest has loaded, so its tiles never show without the frame's multiply (review round 2)", async () => {
  const held = hold();
  const { stage, layer, show } = setup({ width: 120, height: 80 });
  show({ s: 2 });
  await settle();
  // The fine tiles load first; the coarse one is still pending.
  for (const h of held.filter((x) => x.src.includes("/0/"))) h.resolve();
  await settle();
  assert.deepEqual(levels(stage, 0), { 3: "shown: 0-0*", 2: "hidden: ", 1: "hidden: ", 0: "hidden: 0-0 1-0 0-1 1-1" });
  for (const h of held.filter((x) => x.src.includes("/3/"))) h.resolve();
  await settle();
  assert.deepEqual(levels(stage, 0), { 3: "shown: 0-0", 2: "hidden: ", 1: "hidden: ", 0: "shown: 0-0 1-0 0-1 1-1" });
  layer.remove();
});

test("shown tiles outside the view stay up to the cap, the least recently in view removed first", async () => {
  // A long still: level 0 is 2 tiles wide and 40 tall, at 1 texel per CSS px; a 120×80 box sees one tile, with the margin 2×2 (at row 0) or 2×3.
  const tall: StillsDecl = { long: { width: 500, height: 10_240, scale: 2, draw } };
  const stage = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  Object.assign(canvas, { clientWidth: 120, clientHeight: 80, offsetWidth: 120, offsetHeight: 80 });
  stage.append(canvas);
  const layer = UnderLayer.of(asHTMLCanvas(canvas), { stills: tall, images: { long: { tiles: "/t/long/" } } }) ?? assert.fail("no layer");
  const at = async (row: number): Promise<void> => {
    layer.submitted({ still: "long", matrix: [2, 0, 0, 2, 0, -row * 512], multiply: undefined, background: undefined, width: 120, height: 80, ratio: 1 });
    await settle();
  };
  const level0 = (): string[] => (levels(stage, 0)["0"] ?? "").replace(/^\w+: /u, "").split(" ").filter((t) => t !== "");
  for (let row = 0; row < 40; row += 2) await at(row);
  assert.equal(level0().length, KEEP_SEEN + 6, "the cap, plus the 2×3 in view and margin at row 38");
  assert.ok(!level0().includes("0-0") && level0().includes("0-39"), `the oldest went first: ${level0().join(" ")}`);
  layer.remove();
});
