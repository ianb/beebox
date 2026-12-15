// The SVG lowering (src/svg/lower.ts): scene nodes as SVG elements, the
// isolation rules (a clip pushed down when something inside blends, symbols
// and masks isolated), placement recoloring, top-level pixel snapping, text,
// what it skips, and deterministic serialization.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import Sharp from "sharp";
import { parsePath } from "../../src/core/svg-path.js";
import type { Ctx2D } from "../../src/core/ctx2d.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { colorsFrom } from "../../src/scene/colors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { El, SvgDeps } from "../../src/svg/lower.js";
import { lowerScene, pathData } from "../../src/svg/lower.js";
import { isCover } from "../../src/svg/el.js";
import { serializeSvg } from "../../src/svg/serialize.js";

// eslint-disable-next-line no-restricted-syntax -- structural-context boundary: SKRSContext2D is a superset of Ctx2D, as in src/device/open.ts
const colors = colorsFrom(createCanvas(1, 1).getContext("2d") as unknown as Ctx2D);

async function svgOf(draw: (d: DrawTools) => Drawing, deps?: Partial<SvgDeps>): Promise<{ text: string; root: El; unsupported: readonly string[] }> {
  const rec = new SceneRecorder({ width: 100, height: 80 }, { colors, text: await openTextMeasurer() });
  const { scene } = rec.record(draw);
  const r = lowerScene(scene, { colors, png: () => "data:image/png;base64,", ...deps });
  return { text: serializeSvg(r.root), root: r.root, unsupported: r.unsupported };
}

/** Every element with `tag`, depth first. */
function all(e: El, tag: string): El[] {
  const kids = e.children.flatMap((c) => (typeof c === "string" ? [] : all(c, tag)));
  return e.tag === tag ? [e, ...kids] : kids;
}

test("SVG defaults and separate weight and slant on runs", async () => {
  const { root } = await svgOf((d) => [
    d.rect(0, 0, 20, 30, { stroke: "red", strokeDasharray: [0, 0], strokeDashoffset: 2 }),
    d.text(["A", { text: "B", fontStyle: "normal" }, { text: "C", fontWeight: "bold" }], { x: 20, y: 10 }, { fontWeight: 550, fontStyle: "italic" }),
  ]);
  const rect = all(root, "rect")[0];
  assert.equal(rect?.attrs["fill"], "none");
  for (const key of ["stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit"]) assert.equal(rect?.attrs[key], undefined);
  assert.deepEqual(all(root, "tspan").map(({ attrs }) => [attrs["font-weight"], attrs["font-style"]]), [["550", "italic"], ["550", "normal"], ["bold", "italic"]]);
});

test("shapes: fills, strokes and their options, path data, and a full arc as two half arcs", async () => {
  const { root } = await svgOf((d) => [
    d.rect(10, 10, 20, 10, { fill: "#ff0000", stroke: "rgba(0,0,255,0.5)", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "bevel", strokeDasharray: [3, 1] }),
    d.path([["M", 0, 0], ["Q", 5, 5, 10, 0], ["Z"]], { fill: "#00ff00" }),
    d.arc(50, 50, 10, 0, 360, { stroke: "#000", strokeWidth: 1 }),
  ]);
  const rect = all(root, "rect")[0];
  assert.deepEqual(rect?.attrs, { x: "10", y: "10", width: "20", height: "10", fill: "#ff0000", stroke: "#0000ff", "stroke-opacity": "0.5", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "bevel", "stroke-dasharray": "3 1" });
  const [path, arc] = all(root, "path");
  assert.equal(path?.attrs["d"], "M0 0Q5 5 10 0Z");
  assert.match(arc?.attrs["d"] ?? "", /^M60 50A10 10 0 1 1 40 50A10 10 0 1 1 60 50Z$/);
  assert.equal(arc?.attrs["fill"], "none", "no fill is fill none, not SVG's default black");
  // A dapple path may begin without a move (Canvas2D's rule: it starts at its first point); SVG needs the moveto.
  assert.equal(pathData([["C", 1, 2, 3, 4, 5, 6], ["L", 9, 9]]), "M1 2C1 2 3 4 5 6L9 9");
  assert.equal(pathData([["M", 0, 0], ["L", 1, 1], ["Z"], ["L", 5, 5]]), "M0 0L1 1ZL5 5");
});

test("SVG output reads back as the recorded geometry, including clip data and tiny arcs", async () => {
  const data = "M.00002 .00003a.00004 .00003 35 11.00001-.00004s1 2 3 4T5 6z";
  const { root } = await svgOf((d) => [
    d.clip(data, d.path(data, { fill: "red" })),
    d.arc(50, 50, 10, 0, 360, { stroke: "black" }),
  ]);
  const paths = all(root, "path").map((p) => p.attrs["d"] ?? "");
  assert.equal(paths.length, 3);
  for (const d of paths.slice(0, 2)) assert.deepEqual(parsePath(d, "path"), parsePath(data, "path"));
  const circle = parsePath(paths[2] ?? "", "path");
  assert.deepEqual(circle[0], ["M", 60, 50]);
  assert.deepEqual(circle.at(-2)?.slice(-2), [60, 50]);
  assert.deepEqual(parsePath(pathData(circle), "path"), circle);
});

test("a clip with nothing blending inside cuts one layer; with a blend inside it moves onto each element, so the blend still reads the target (R4)", async () => {
  const plain = await svgOf((d) => d.clip([[0, 0], [50, 0], [50, 50]], [d.rect(0, 0, 50, 50, { fill: "#f00" }), d.rect(0, 0, 50, 50, { fill: "#00f" })]));
  const g = all(plain.root, "g").find((e) => e.attrs["clip-path"] !== undefined);
  assert.ok(g, "the clip is on a <g>");
  assert.equal(g.attrs["opacity"], "0.9999", "drawn as one layer, so opaque shapes inside do not show at the clip's edge");
  const [cover, ...shapes] = g.children;
  assert.deepEqual(typeof cover === "string" ? cover : cover?.attrs, { x: "0", y: "0", width: "50", height: "50", fill: "none" }, "first, a rect over the clip's box that draws nothing (el.ts, coverEl)");
  assert.ok(isCover(cover));
  assert.equal(shapes.length, 2);

  const blended = await svgOf((d) => [d.rect(0, 0, 100, 80, { fill: "#888" }), d.group({ translate: [10, 0] }, d.clip([[0, 0], [50, 0], [50, 50]], d.rect(0, 0, 50, 50, { fill: "#f00", blend: "screen" })))]);
  assert.equal(all(blended.root, "g").filter((e) => e.attrs["clip-path"] !== undefined).length, 0, "no clipped group isolates the blend");
  const rect = all(blended.root, "rect").find((e) => e.attrs["fill"] === "#ff0000");
  assert.ok(rect?.attrs["clip-path"]);
  assert.equal(rect.attrs["style"], "mix-blend-mode:screen");
});

test("a symbol is defined once, isolated, and placed with <use>; a placement in the scene snaps to whole pixels (R7)", async () => {
  const { root } = await svgOf((d) => {
    const p = d.symbol({ key: "dot", width: 10, height: 10 }, () => d.circle(5, 5, 4, { fill: "#000" }));
    return [d.use(p, 10.4, 20), d.group({ translate: [0.3, 0] }, d.use(p, 30, 20.6, { opacity: 0.5, blend: "multiply" }))];
  });
  const defs = all(root, "g").filter((e) => e.attrs["data-symbol"] === "dot");
  assert.equal(defs.length, 1);
  assert.equal(defs[0]?.attrs["style"], "isolation:isolate");
  const uses = all(root, "use");
  assert.deepEqual(uses.map((u) => u.attrs["transform"]), ["translate(10 20)", "translate(29.7 21)"]);
  assert.equal(uses[1]?.attrs["opacity"], "0.5");
  assert.equal(uses[1]?.attrs["style"], "mix-blend-mode:multiply");
});

test("a mask is an alpha mask (R6), not SVG's default luminance; its art and body are isolated", async () => {
  const { root } = await svgOf((d) => d.mask(d.rect(0, 0, 50, 50, { fill: "#000" }), d.rect(0, 0, 100, 80, { fill: "#f00" })));
  const mask = all(root, "mask")[0];
  assert.equal(mask?.attrs["mask-type"], "alpha");
  const inner = mask?.children[0];
  assert.ok(inner !== undefined && typeof inner !== "string");
  assert.equal(inner.attrs["style"], "isolation:isolate");
});

test("a placement's multiply then tint is one sRGB color matrix, alpha kept", async () => {
  const { root } = await svgOf((d) => {
    const p = d.symbol({ key: "sq", width: 10, height: 10 }, () => d.rect(0, 0, 10, 10, { fill: "#fff" }));
    return d.use(p, 0, 0, { multiply: "rgba(255,0,0,0.5)", tint: "rgba(0,0,255,0.25)" });
  });
  const filter = all(root, "filter")[0];
  assert.equal(filter?.attrs["color-interpolation-filters"], "sRGB");
  // r: (1 + (1 − 1)·0.5)·0.75 = 0.75; g, b: (1 + (0 − 1)·0.5)·0.75 = 0.375; offsets: tint × 0.25 = 0, 0, 0.25
  assert.equal(all(root, "feColorMatrix")[0]?.attrs["values"], "0.75 0 0 0 0  0 0.375 0 0 0  0 0 0.375 0 0.25  0 0 0 1 0");
});

test("fontWeight takes \"normal\", as CSS and SVG do", async () => {
  const { root } = await svgOf((d) => d.text(["a", { text: "b", fontWeight: "normal" }], { x: 10, y: 20 }, { fontSize: 12, fill: "#000", fontWeight: "normal" }));
  assert.equal(all(root, "text")[0]?.attrs["font-weight"], "normal");
});

test("text keeps its recorded per-character positions and baselines; a halo is a round-joined stroke under the fill", async () => {
  const { root } = await svgOf((d) => d.text("Hi", { x: 10, y: 20 }, { fontSize: 12, fill: "#000", halo: "#fff", fontWeight: "bold" }));
  const text = all(root, "text")[0];
  assert.equal(text?.attrs["paint-order"], "stroke");
  assert.equal(text?.attrs["stroke-linejoin"], "round");
  assert.equal(text?.attrs["font-weight"], "bold");
  const span = all(root, "tspan")[0];
  assert.equal(span?.attrs["x"]?.split(" ").length, 2, "one x per character");
  assert.deepEqual(span?.children, ["Hi"]);
});

test("unsupported brushes are named individually, once, and the fill survives", async () => {
  const { root, unsupported } = await svgOf((d) => (["bristle", "oil", "smudge", "wet"] as const).map(brush =>
    d.rect(0, 0, 50, 50, { fill: "red", stroke: "#000", strokeWidth: 3, brush })));
  assert.equal(all(root, "rect").length, 4);
  assert.deepEqual(unsupported.map(line => line.split(" ")[0]), ["bristle", "smudge", "wet"]);
});

test("serialization escapes text and attributes and gives the same bytes for the same scene", async () => {
  const draw = (d: DrawTools): Drawing => d.text("a < b & \"c\"", { x: 5, y: 20 }, { fontSize: 10, fill: "#000", name: 'x"y' });
  const a = await svgOf(draw);
  const b = await svgOf(draw);
  assert.equal(a.text, b.text);
  assert.match(a.text, /a &lt; b &amp; "c"/);
  assert.match(a.text, /data-name="x&quot;y"/);
});

test("a clip is a layer only where one thing can lie under another: not around one outline painted once", async () => {
  const tri: [number, number][] = [[0, 0], [50, 0], [50, 50]];
  const clipped = async (inside: (d: DrawTools) => Drawing): Promise<El> => {
    const { root } = await svgOf((d) => d.clip(tri, inside(d)));
    const g = all(root, "g").find((e) => e.attrs["clip-path"] !== undefined);
    assert.ok(g, "the clip is on a <g>");
    return g;
  };
  const once: ((d: DrawTools) => Drawing)[] = [
    (d) => d.rect(0, 0, 50, 50, { fill: "#f00" }),
    (d) => d.path("M0 0L50 50", { stroke: "#00f", strokeWidth: 4 }),
    (d) => d.circle(20, 20, 30, { fill: "#f00", opacity: 0.5 }),
  ];
  for (const inside of once) {
    const g = await clipped(inside);
    assert.equal(g.attrs["opacity"], undefined, "no layer");
    assert.equal(g.children.length, 1, "and so no cover");
  }
  const layered: ((d: DrawTools) => Drawing)[] = [
    // A fill and then a stroke over it.
    (d) => d.rect(0, 0, 50, 50, { fill: "#f00", stroke: "#00f", strokeWidth: 4 }),
    (d) => [d.rect(0, 0, 50, 50, { fill: "#f00" }), d.rect(10, 10, 5, 5, { fill: "#00f" })],
    // One child that holds several.
    (d) => d.group({ translate: [1, 1] }, [d.rect(0, 0, 50, 50, { fill: "#f00" }), d.rect(0, 0, 50, 50, { fill: "#00f" })]),
    (d) => d.use(d.symbol({ key: "two" }, () => [d.rect(0, 0, 50, 50, { fill: "#f00" }), d.rect(0, 0, 50, 50, { fill: "#00f" })]), 0, 0),
    (d) => d.text("overlapping glyphs", { x: 0, y: 20 }),
  ];
  for (const inside of layered) {
    const g = await clipped(inside);
    assert.equal(g.attrs["opacity"], "0.9999");
    assert.ok(isCover(g.children[0]), "led by its cover");
    assert.equal(g.children.filter((c) => isCover(c)).length, 1);
  }
});

test("a clipped layer's cover is the box of the clip's shapes, in the layer's own coordinates", async () => {
  const { root } = await svgOf((d) => d.group({ translate: [7, 3], scale: 2 }, d.clip(["M10 5H30V25H10Z", [[20, 0], [45, 0], [45, 12]]], [d.rect(0, 0, 50, 50, { fill: "#f00" }), d.rect(0, 0, 50, 50, { fill: "#00f" })])));
  const g = all(root, "g").find((e) => e.attrs["clip-path"] !== undefined);
  const cover = g?.children[0];
  assert.deepEqual(typeof cover === "string" ? cover : cover?.attrs, { x: "10", y: "0", width: "35", height: "25", fill: "none" });
});

test("a clip moved onto a translated <use> is drawn in the <use>'s own coordinates, so it stays where the sketch put it", async () => {
  const { root } = await svgOf((d) => {
    const p = d.symbol({ key: "sq", width: 10, height: 10 }, () => d.rect(0, 0, 10, 10, { fill: "#f00" }));
    return d.clip([[20, 0], [40, 0], [40, 40], [20, 40]], d.use(p, 20, 0, { blend: "multiply" }));
  });
  const use = all(root, "use")[0];
  assert.equal(use?.attrs["transform"], "translate(20 0)");
  const shape = all(root, "clipPath").flatMap((c) => c.children)[0];
  assert.ok(shape !== undefined && typeof shape !== "string");
  assert.equal(shape.attrs["transform"], "matrix(1 0 0 1 -20 0)", "the clip moved back by the <use>'s translate");
});

test("a blending group's own clip joins the outer clips on the group itself: no wrapper isolates its blend (R5)", async () => {
  const { root } = await svgOf((d) => [
    d.rect(0, 0, 100, 80, { fill: "#888" }),
    d.clip([[0, 0], [60, 0], [60, 60]], d.group({ blend: "multiply", clip: [[0, 0], [50, 0], [0, 50]] }, [d.rect(0, 0, 50, 50, { fill: "#f00" })])),
  ]);
  const clipped = all(root, "g").filter((e) => e.attrs["clip-path"] !== undefined);
  assert.equal(clipped.length, 1);
  assert.match(clipped[0]?.attrs["style"] ?? "", /mix-blend-mode:multiply/);
  const chain = all(root, "clipPath");
  assert.equal(chain.length, 2, "outer clip, then the group's own, chained");
  assert.ok(chain.some((c) => c.attrs["clip-path"] !== undefined));
});

test("a mask's region is its art's box, so art far from the origin still masks", async () => {
  const { root } = await svgOf((d) => d.group({ translate: [-110000, 0] }, d.mask(d.rect(110000, 0, 50, 50, { fill: "#000" }), d.rect(110000, 0, 100, 80, { fill: "#f00" }))));
  const mask = all(root, "mask")[0];
  assert.equal(mask?.attrs["x"], "109999");
  assert.equal(mask?.attrs["width"], "52");
});

test("placements snap to whole device pixels at the run's ratio; text styles are always explicit; coincident gradient ends paint the last stop", async () => {
  const { root } = await svgOf(
    (d) => {
      const p = d.symbol({ key: "dot", width: 4, height: 4 }, () => d.rect(0, 0, 4, 4, { fill: "#000" }));
      return [
        d.use(p, 10.4, 20),
        d.text("a", { x: 0, y: 10 }, { fontSize: 10, fill: "#000" }),
        d.rect(0, 0, 10, 10, { fill: d.linearGradient(5, 5, 5, 5, [[0, "#ff0000"], [1, "#0000ff"]]) }),
      ];
    },
    { ratio: 2 },
  );
  assert.equal(all(root, "use")[0]?.attrs["transform"], "translate(10.5 20)");
  const text = all(root, "text")[0];
  assert.equal(text?.attrs["font-weight"], "400");
  assert.equal(text?.attrs["font-style"], "normal");
  assert.equal(all(root, "rect").find((r) => r.attrs["width"] === "10")?.attrs["fill"], "#0000ff");
});

test("an unsupported feature report names where the figure first made such a drawing", async () => {
  const { unsupported } = await svgOf((d) => d.rect(0, 0, 10, 10, { stroke: "#000", brush: "wet" }), { site: () => "sketch-tea.ts:12" });
  assert.match(unsupported[0] ?? "", /wet unsupported in SVG.*first at sketch-tea.ts:12.*docs\/svg.md/u);
});

test("a blend inside a clip reads what is below the clip (R4); the same blend inside a symbol reads only the symbol (R7)", async () => {
  const blob = (d: DrawTools): Drawing => d.group({ blend: "multiply" }, [d.circle(20, 20, 15, { fill: "#d08bd0" })]);
  const { root } = await svgOf((d) => {
    const pic = d.symbol({ key: "p", width: 40, height: 40 }, () => [d.rect(0, 0, 40, 40, { fill: "#fff" }), blob(d)]);
    return [d.rect(0, 0, 100, 80, { fill: "#4d9de0" }), d.clip([[0, 0], [40, 0], [0, 40]], blob(d)), d.use(pic, 50, 0)];
  });
  const blended = all(root, "g").filter((g) => /mix-blend-mode:multiply/.test(g.attrs["style"] ?? ""));
  assert.equal(blended.length, 2);
  // In the clip: the clip-path sits on the blending group itself, so no isolated wrapper is between it and the backdrop.
  const inClip = blended.find((g) => g.attrs["clip-path"] !== undefined);
  assert.ok(inClip !== undefined);
  // In the symbol: the definition is one isolated group, so the blend meets the symbol's white and nothing else.
  const def = all(root, "g").find((g) => g.attrs["data-symbol"] !== undefined);
  assert.match(def?.attrs["style"] ?? "", /isolation:isolate/);
  assert.ok(def !== undefined && all(def, "g").some((g) => /mix-blend-mode:multiply/.test(g.attrs["style"] ?? "")));
});

test("effects: blur and paper as one filter on the group or shape layer, glow below the art", async () => {
  const { root, unsupported } = await svgOf((d) => [
    d.group({ effects: { blur: 2, paper: 0.5 } }, d.rect(10, 10, 20, 10, { fill: "#f00" })),
    d.rect(40, 10, 20, 10, { fill: "#0f0", effects: { blur: [3, 1] } }),
    d.group({ effects: { glow: { blur: 2, color: "#fff" } } }, d.rect(70, 10, 20, 10, { fill: "#00f" })),
  ]);
  const filters = all(root, "filter");
  assert.equal(filters.length, 3);
  const [both, xy] = filters;
  assert.deepEqual(
    both?.children.map((c) => (typeof c === "string" ? c : c.tag)),
    ["feGaussianBlur", "feImage", "feTile", "feComposite"],
  );
  assert.equal(all(xy ?? root, "feGaussianBlur")[0]?.attrs.stdDeviation, "3 1");
  const users = all(root, "g").filter((g) => g.attrs.filter !== undefined);
  assert.equal(users.length, 3);
  assert.deepEqual(unsupported, []);
  assert.equal(all(root, "feFuncA")[1]?.attrs.exponent, "2");
});

test("background ink fills the root even under transforms in a mask or symbol filter", async () => {
  const { root } = await svgOf((d) => {
    const p = d.symbol({ key: "blur", width: 20, height: 10 }, () =>
      d.group({ effects: { blur: 2 } }, d.group({ translate: [77, 0] }, d.background("blue"))));
    return [
      d.group({ translate: [10, 5] }, d.mask(d.background("black"), d.circle(40, 30, 10, { fill: "red" }))),
      d.use(p, 0, 0),
    ];
  });
  const bounds = (tag: string) => ["x", "y", "width", "height"].map((k) => all(root, tag)[0]?.attrs[k]);
  assert.deepEqual(bounds("mask"), ["-11", "-6", "102", "82"]);
  assert.equal(all(root, "ellipse").length, 1);
  assert.deepEqual(bounds("filter"), ["-7", "-7", "34", "24"]);
  assert.equal(all(root, "feGaussianBlur").length, 1);
});

/** Red multiplying blue is black. Red drawn on transparency first stays red. */
async function multiplyPixels(wrap: (d: DrawTools, child: Drawing) => Drawing): Promise<number[][]> {
  const { text, unsupported } = await svgOf((d) => [
    d.rect(0, 0, 100, 80, { fill: "blue" }),
    wrap(d, d.rect(0, 0, 60, 40, { fill: "red", blend: "multiply" })),
  ]);
  assert.deepEqual(unsupported, []);
  const data = await Sharp(Buffer.from(text)).ensureAlpha().raw().toBuffer();
  return [20, 50].map((x) => [...data.subarray((1000 + x) * 4, (1000 + x + 1) * 4)]);
}

test("SVG pixels: a fade reaching exactly 1 exposes the backdrop unless isolation is forced", async () => {
  for (const isolate of [false, true]) {
    const frames = [];
    for (const opacity of [0.999, 1]) {
      const [pixel] = await multiplyPixels((d, child) => d.group({ opacity, isolate }, child));
      frames.push(pixel);
    }
    const red = [255, 0, 0, 255];
    assert.deepEqual(frames, [red, isolate ? red : [0, 0, 0, 255]]);
  }
});

test("SVG pixels: a group's own clip isolates a multiply child, a separate clip preserves access to the backdrop", async () => {
  const clip = "M0 0H30V40H0Z";
  const blue = [0, 0, 255, 255];
  assert.deepEqual(await multiplyPixels((d, child) => d.group({ translate: [10, 0], clip }, child)), [[255, 0, 0, 255], blue]);
  assert.deepEqual(await multiplyPixels((d, child) => d.group({ translate: [10, 0] }, d.clip(clip, child))), [[0, 0, 0, 255], blue]);
});

test("SVG fades fill and stroke once, keeping paint alpha, brush opacity and enclosing fades separate", async () => {
  const { root } = await svgOf(d => d.group({ opacity: 0.8 }, [
    d.rect(10, 10, 40, 30, { opacity: 0.5, fill: "rgba(255,0,0,0.25)", stroke: "blue", strokeWidth: 10, blend: "screen" }),
    d.circle(15, 15, 5, { opacity: 0.6, fill: "green", effects: { blur: 1 } }),
    d.line(5, 5, 40, 5, { opacity: 0.5, stroke: "blue", brush: { preset: "ink", opacity: 0.4 } }),
    d.circle(50, 50, 10, { opacity: 0.7, fill: "red", stroke: "blue", brush: { preset: "ink", opacity: 0.3 } }),
  ]));
  const boxes = all(root, "rect").filter(r => r.attrs["fill"] === "#ff0000");
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0]?.attrs["opacity"], "0.5");
  assert.equal(boxes[0]?.attrs["fill-opacity"], "0.25");
  assert.equal(boxes[0]?.attrs["stroke"], "#0000ff");
  const groups = all(root, "g");
  assert.ok(groups.some(g => g.attrs["filter"] && g.attrs["opacity"] === "0.6"));
  assert.deepEqual(groups.flatMap(g => g.attrs["opacity"] ?? []).toSorted(), ["0.2", "0.3", "0.6", "0.7", "0.8"]);
});

test("SVG pixels have the same alpha on the fill, the stroke and their overlap", async () => {
  const { text } = await svgOf(d => d.rect(10, 10, 40, 30, { opacity: 0.5, fill: "red", stroke: "blue", strokeWidth: 10 }));
  const data = await Sharp(Buffer.from(text)).ensureAlpha().raw().toBuffer();
  const pixels = [25, 7, 12].map(x => {
    const i = 4 * (20 * 100 + x);
    return [...data.subarray(i, i + 4)];
  });
  assert.deepEqual(pixels, [[255, 0, 0, 128], [0, 0, 255, 128], [0, 0, 255, 128]]);
});
