// The live SVG (history/2026-12-12-svg-plan.md stages 3 and 4): a symbol version is built into
// the DOM once and kept across frames; a frame that only moves a placement
// changes one attribute; a definition no frame uses is removed after a while;
// what keeps moving goes into its own <svg> layer.
import { SvgSurface } from "../../../src/browser/scene/svg-surface.js";
import { Pan } from "../../../src/browser/scene/live-pan.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { createCanvas } from "@napi-rs/canvas";
import type { Ctx2D } from "../../../src/core/ctx2d.js";
import type { Drawing, DrawingNode, DrawingSymbol, DrawTools } from "../../../src/core/tea.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { colorsFrom } from "../../../src/scene/colors.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";
import { LiveSvg } from "../../../src/browser/scene/live-svg.js";

const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window, document, Node: window.Node, HTMLElement: window.HTMLElement, Element: window.Element });

// eslint-disable-next-line no-restricted-syntax -- structural-context boundary: SKRSContext2D is a superset of Ctx2D, as in src/device/open.ts
const colors = colorsFrom(createCanvas(1, 1).getContext("2d") as unknown as Ctx2D);

async function live(): Promise<{ svg: LiveSvg; frame: (draw: (d: DrawTools) => Drawing) => ReturnType<LiveSvg["show"]> }> {
  const rec = new SceneRecorder({ width: 100, height: 80 }, { colors, text: await openTextMeasurer() });
  const host = document.createElement("div");
  document.body.append(host);
  // eslint-disable-next-line no-restricted-syntax -- linkedom's element stands in for the browser's
  const svg = new LiveSvg(host as unknown as Element, { colors, png: () => "data:image/png;base64," });
  return { svg, frame: (draw) => svg.show(rec.record(draw).scene) };
}

const tree = (d: DrawTools): DrawingSymbol => d.symbol({ key: "tree" }, () => [d.circle(0, -10, 8, { fill: "#2a7" }), d.rect(-1, -2, 2, 4, { fill: "#753" })]);

test("a symbol is built once and kept; a frame that moves its placement changes one attribute", async () => {
  const { svg, frame } = await live();
  const first = frame((d) => [d.rect(0, 0, 100, 80, { fill: "#eee" }), d.use(tree(d), 10, 20)]);
  assert.ok(first.made >= 1);
  const def = svg.host.querySelector("[data-symbol]");
  assert.ok(def !== null);
  const moved = frame((d) => [d.rect(0, 0, 100, 80, { fill: "#eee" }), d.use(tree(d), 30, 20)]);
  assert.equal(moved.made, 0, "nothing new to define");
  assert.equal(moved.changes, 1, "only the <use>'s transform");
  assert.equal(svg.host.querySelector("[data-symbol]"), def, "the same definition element");
  assert.equal(svg.host.querySelector("use")?.getAttribute("transform"), "translate(30 20)");
  const same = frame((d) => [d.rect(0, 0, 100, 80, { fill: "#eee" }), d.use(tree(d), 30, 20)]);
  assert.equal(same.changes, 0);
});

test("the body follows added, replaced and removed drawings", async () => {
  const { svg, frame } = await live();
  frame((d) => [d.rect(0, 0, 10, 10, { fill: "#f00" }), d.circle(50, 50, 5, { fill: "#00f" })]);
  frame((d) => [d.circle(5, 5, 5, { fill: "#f00" }), d.circle(50, 50, 5, { fill: "#00f" }), d.text("hi", { x: 1, y: 1 }, { fontSize: 10 })]);
  // The first layer's first child is the definitions.
  const body = (): string[] => [...(svg.layers[0]?.children ?? [])].slice(1).map((e) => e.tagName.toLowerCase());
  assert.deepEqual(body(), ["ellipse", "ellipse", "text"]);
  frame((d) => [d.text("ho", { x: 1, y: 1 }, { fontSize: 10 })]);
  assert.deepEqual(body(), ["text"]);
  assert.equal(svg.layers[0]?.lastElementChild?.textContent, "ho");
});

test("a definition no frame has used for a while is removed, and made again if it returns", async () => {
  const { svg, frame } = await live();
  frame((d) => d.use(tree(d), 10, 20));
  assert.equal(svg.held.defs, 1);
  for (let i = 0; i < 700; i++) frame((d) => d.rect(0, 0, 10, 10, { fill: "#000" }));
  assert.equal(svg.held.defs, 0);
  assert.equal(svg.host.querySelector("[data-symbol]"), null);
  const back = frame((d) => d.use(tree(d), 10, 20));
  assert.equal(back.made, 1);
});

test("a nested symbol lives as long as its parent, and an aged-out pair drops the lookup and recorder hold together", async () => {
  const { svg, frame } = await live();
  const grove = (d: DrawTools): Drawing => {
    const child = tree(d);
    const p = d.symbol({ key: "grove" }, () => [d.use(child, 4, 0), d.use(child, 16, 0)]);
    return d.use(p, 2, 25);
  };
  const rec = new SceneRecorder({ width: 100, height: 80 }, { colors });
  const scene = rec.record(grove).scene;
  const [root] = scene.children;
  assert.ok(root?.kind === "use" && root.symbol.kind === "symbol");
  const [child] = root.symbol.children;
  assert.ok(child?.kind === "use");
  const check = (): void => {
    const ids = [...svg.host.querySelectorAll("[id]")].map((e) => e.id);
    assert.equal(ids.length, 2);
    assert.equal(new Set(ids).size, ids.length);
    const uses = [...svg.host.querySelectorAll("use")];
    assert.equal(uses.length, 3);
    for (const use of uses) assert.ok(ids.includes(use.getAttribute("href")?.slice(1) ?? ""));
    assert.ok(svg.holds(root.symbol) && svg.holds(child.symbol));
    assert.equal(svg.held.elements, svg.host.querySelectorAll("defs *").length + svg.held.bodyElements);
  };
  assert.equal(svg.show(scene).made, 2);
  check();
  let dropped = 0;
  for (let i = 0; i < 700; i++) dropped += frame((d) => d.rect(0, 0, 1, 1, { fill: "#fff" })).dropped;
  assert.equal(dropped, 2);
  assert.ok(!svg.holds(root.symbol) && !svg.holds(child.symbol));
  assert.equal(svg.show(scene).made, 2);
  check();
  svg.clear();
  assert.equal(svg.held.elements, 0);
});

// A map: tiles under and over a moving car, all inside one moved and clipped <g>.
const tile = (d: DrawTools, i: number): DrawingSymbol => d.symbol({ key: `tile-${String(i)}` }, () => [d.rect(0, 0, 20, 20, { fill: "#8c8" }), d.circle(10, 10, 5, { fill: "#363" })]);
const map = (...[d, carX, blend]: [DrawTools, number, "multiply"?]): Drawing =>
  d.group({ translate: [5, 5] }, [
    d.clip([[0, 0], [90, 0], [90, 70], [0, 70]], [
      d.use(tile(d, 0), 0, 0),
      d.use(tile(d, 1), 20, 0),
      d.rect(carX, 30, 6, 3, { fill: "#d22", ...(blend === undefined ? {} : { blend }) }),
      d.use(tile(d, 2), 40, 0),
      d.use(tile(d, 3), 60, 0),
    ]),
  ]);

test("what keeps moving goes into its own layer, between the still parts, and the still layers are left alone", async () => {
  const { svg, frame } = await live();
  frame((d) => map(d, 10));
  assert.equal(svg.layers.length, 1, "nothing has moved yet");
  let last = frame((d) => map(d, 11));
  for (let x = 12; x < 16; x++) last = frame((d) => map(d, x));
  assert.equal(last.layers, 3);
  const [under, moving, over] = svg.layers;
  assert.equal(under?.querySelectorAll("use").length, 2);
  assert.equal(moving?.querySelectorAll("use").length, 0);
  assert.equal(moving?.querySelectorAll("rect[fill='#dd2222']").length, 1);
  assert.equal(over?.querySelectorAll("use").length, 2);
  // Every layer repeats the moved, clipped <g>s, each led by the clip's cover (svg/el.ts, coverEl).
  for (const l of svg.layers) {
    const clip = l.querySelector("g[transform] > g[clip-path]");
    assert.ok(clip !== null);
    assert.equal(clip.firstElementChild?.getAttribute("fill"), "none");
    assert.equal(clip.querySelectorAll("rect[fill='none']").length, 1);
  }
  const still = [...(under?.querySelectorAll("*") ?? []), ...(over?.querySelectorAll("*") ?? [])];
  const moved = frame((d) => map(d, 16));
  assert.equal(moved.changes, 1, "only the car's x");
  assert.deepEqual([...(under?.querySelectorAll("*") ?? []), ...(over?.querySelectorAll("*") ?? [])], still);
  // Still for a while: one layer again.
  for (let i = 0; i < 40; i++) last = frame((d) => map(d, 16));
  assert.equal(last.layers, 1);
  assert.equal(svg.layers[0]?.querySelectorAll("use").length, 4);
});

test("a list where something blends is not split: a blend reads only its own <svg>", async () => {
  const { frame } = await live();
  let last = frame((d) => map(d, 10, "multiply"));
  for (let x = 11; x < 16; x++) last = frame((d) => map(d, x, "multiply"));
  assert.equal(last.layers, 1);
});

test("a pan moves the layers inside the camera by CSS, and the DOM's camera follows when it holds still", async () => {
  const { svg, frame } = await live();
  svg.setBox(200, 160);
  const cam = (...[d, x, carX]: [DrawTools, number, number]): Drawing => [d.rect(0, 0, 100, 80, { fill: "#fff" }), d.group({ matrix: [1, 0, 0, 1, x, 0] }, [map(d, carX)]), d.text("UI", { x: 2, y: 2 }, { fontSize: 8 })];
  for (let i = 0; i < 6; i++) frame((d) => cam(d, 0, 10 + i));
  const camera = (l: SVGSVGElement): string | null => [...l.children].find((c) => c.tagName.toLowerCase() === "g")?.getAttribute("transform") ?? null;
  const moving = (): SVGSVGElement[] => svg.layers.filter((l) => camera(l) !== null);
  const fixed = (): SVGSVGElement[] => svg.layers.filter((l) => camera(l) === null);
  assert.equal(moving().length, 3, "under the car, the car, over the car");
  assert.equal(fixed().length, 2, "the background and the UI have layers of their own");
  frame((d) => cam(d, 7, 16));
  for (const l of moving()) {
    assert.equal(camera(l), "matrix(1 0 0 1 0 0)", "the DOM keeps the camera where it was");
    // Seven scene pixels are 14 CSS pixels on a figure drawn at twice its size.
    assert.equal(l.style.transform, "matrix(1, 0, 0, 1, 14, 0)");
  }
  for (const l of fixed()) assert.equal(l.style.transform, "");
  await new Promise((r) => setTimeout(r, 250));
  for (const l of moving()) {
    assert.equal(camera(l), "matrix(1 0 0 1 7 0)");
    assert.equal(l.style.transform, "");
  }
  frame((d) => cam(d, 12, 17));
  assert.ok(moving().some((l) => l.style.transform));
  svg.setBox(150, 100);
  assert.equal(moving().length, 3);
  for (const l of moving()) assert.equal(camera(l), "matrix(1 0 0 1 12 0)", "resizing preserves the current pan");
});

test("an item that comes or goes does not shift the placed symbols after it: they are followed by key", async () => {
  const { svg, frame } = await live();
  const tiles = (d: DrawTools): DrawingNode[] => [0, 1, 2, 3].map((i) => d.use(tile(d, i), i * 20, 0));
  frame((d) => tiles(d));
  const uses = [...svg.host.querySelectorAll("use")];
  const came = frame((d) => [d.use(tile(d, 9), 0, 40), ...tiles(d)]);
  assert.equal(came.changes, 1, "one <use> added");
  assert.deepEqual([...svg.host.querySelectorAll("use")].slice(1), uses);
  const went = frame((d) => [d.use(tile(d, 9), 0, 40), ...tiles(d)].filter((_, i) => i !== 2));
  assert.equal(went.changes, 1, "one <use> removed");
});

test("splitting and rejoining a moving layer preserves the uses above it in place", async () => {
  const { svg, frame } = await live();
  const show = (x: number) => frame((d) => [
    d.rect(0, 0, 100, 80, { fill: "#fed" }),
    d.group({ translate: [4, 5] }, [
      d.use(tile(d, 0), 0, 0),
      d.rect(x, 0, 3, 8, { fill: "#d22" }),
      [1, 2, 3, 4].map((i) => d.use(tile(d, i), i * 16, 5)),
    ]),
    d.circle(8, 8, 3, { fill: "#ddd" }),
  ]);
  assert.equal(show(0).layers, 3);
  const front = svg.layers[1];
  const uses = [...(front?.querySelectorAll("use") ?? [])].slice(1);
  assert.equal(uses.length, 4);
  const check = (i: number): void => {
    assert.equal(svg.layers[i], front);
    assert.deepEqual([...svg.host.querySelectorAll("use")].slice(1), uses);
    assert.deepEqual([...svg.host.children], svg.layers);
    assert.equal(svg.layers[0]?.firstElementChild?.tagName.toLowerCase(), "defs");
    assert.equal(svg.layers.at(-1)?.querySelector("ellipse")?.getAttribute("cx"), "8");
  };
  show(1);
  assert.equal(show(2).layers, 5);
  check(3);
  for (let i = 0; i < 40; i++) show(2);
  assert.equal(svg.layers.length, 3);
  check(1);
});

test("a multiply sibling above the camera stays with its backdrop", async () => {
  const { frame } = await live();
  for (let x = 10; x < 16; x++) {
    const shown = frame((d) => [map(d, x), d.rect(0, 0, 80, 80, { fill: "#888", blend: "multiply" })]);
    assert.equal(shown.layers, 1);
  }
});

test("the inverse viewport must fit the saved layer during compositor motion", () => {
  const box = { sceneW: 100, sceneH: 100, cssW: 200, cssH: 100 };
  const moves = (matrix: string, sceneW?: number): boolean => {
    const pan = new Pan(() => {});
    pan.update("matrix(1 0 0 1 0 0)", box);
    const result = pan.update("matrix(" + matrix + ")", { ...box, sceneW: sceneW ?? 100 });
    pan.cancel();
    return result.css !== "";
  };
  assert.ok(!moves(".75 0 0 .75 -25 0"));
  assert.ok(!moves("0 1 -1 0 0 0"));
  assert.ok(!moves(".5 0 0 2 0 0"));
  assert.ok(moves("1 0 0 1 48 0"));
  assert.ok(!moves("1 0 0 1 48 0", 80));
  assert.ok(moves(".75 0 0 .75 5 5"));
});

test("SvgSurface watches repeat drawings only with cost warnings and respects sound", async () => {
  for (const costWarnings of [false, true]) {
    const logs: string[] = [];
    let frame = 0;
    const surface = new SvgSurface({
      canvas: document.createElement("canvas"), size: { width: 100, height: 80 }, seed: 1, ratio: 1, decl: {},
      text: await openTextMeasurer(), colors, costWarnings, draw: () => [], onError: (e) => { throw e; },
    }).bind((args) => logs.push(args.join(" ")), () => frame);
    for (; frame < 80; frame++) surface.draw({ frame }, {}, true);
    assert.equal(logs.length, 0);
    for (; frame < 150; frame++) surface.draw({ frame }, {});
    await surface.drawn;
    assert.equal(logs.filter((s) => s.includes("same drawing")).length, costWarnings ? 1 : 0);
    await surface.destroy();
  }
});

test("paper PNGs belong to one renderer and a new ratio rebuilds nested filters", () => {
  const rec = new SceneRecorder({ width: 100, height: 80 }, { colors });
  const { scene } = rec.record((d) => d.use(d.symbol({ key: "paper" }, () =>
    d.group({ effects: { paper: 0.5 } }, d.rect(0, 0, 10, 10, { fill: "red" }))), 0, 0));
  let encoded = 0;
  const make = (): LiveSvg => new LiveSvg(document.createElement("div"), { colors, png: () => String(++encoded) });
  const svg = make();
  svg.show(scene);
  svg.show(scene);
  assert.equal(encoded, 1);
  make().show(scene);
  assert.equal(encoded, 2);
  svg.show(scene, 2);
  assert.equal(encoded, 3);
  assert.equal(svg.host.querySelector("feImage")?.getAttribute("width"), "128");
});

test("only surfaces with a cost reader accumulate symbol costs", async () => {
  for (const collectSymbolCosts of [false, true]) {
    const surface = new SvgSurface({
      canvas: document.createElement("canvas"), size: { width: 100, height: 80 }, seed: 1, ratio: 1, decl: {},
      text: await openTextMeasurer(), colors, collectSymbolCosts, costWarnings: true,
      draw: (d) => d.use(tree(d), 10, 20), onError: (e) => { throw e; },
    });
    surface.draw({}, {});
    await surface.drawn;
    assert.deepEqual(surface.symbolCosts().map((c) => c.key), collectSymbolCosts ? ["tree"] : []);
    assert.deepEqual(surface.symbolCosts(), []);
    await surface.destroy();
  }
});
