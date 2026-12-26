// The dev-loop checklist (beebox/docs/plans/dapple-scene/stage4/dev-loop.md)
// as runnable sketches: each makes one mistake an agent really makes, and names
// the channel its message should come out on and what the text must name.
// `run-case.ts` runs them through the headless runner; renderer.gpu.test.ts asserts.
// A row with `gap` is not met yet: its proposal needs a decision, and its test
// is marked todo.
import type { Drawing, Msg, ParamValues, ParamsDecl, DrawingSymbol, DrawTools } from "../../../src/core/tea.js";

/** Where the message comes out: a thrown error (and its transcript line), a transcript warning, or nothing. */
export type Channel = "error" | "warning" | "none";

export interface Model {
  readonly t: number;
  readonly color: string;
}

export interface DevLoopCase {
  /** The checklist row's id. */
  readonly id: string;
  readonly mistake: string;
  readonly channel: Channel;
  /** What the message must name, each as a pattern over the error message or the warning lines (with the sketch line). */
  readonly names: readonly RegExp[];
  /** What the scene outline (`--scene`) must show, for a row whose claim is about the recorded scene. */
  readonly outline?: readonly RegExp[];
  /** An error the sketch's stack cannot place: why its transcript has no `at` line. */
  readonly noSketchLine?: string;
  /** Not met yet: the proposal, for a decision. */
  readonly gap?: string;
  readonly ticks?: number;
  readonly size?: { readonly width: number; readonly height: number };
  readonly params?: ParamsDecl;
  readonly update?: (model: Model, msg: Msg) => Model;
  readonly draw: (...args: [DrawTools, Model, ParamValues<ParamsDecl>]) => Drawing;
}

const CASE_FILE = /cases\.ts:\d+/;
const fill = { fill: "#2a9d8f" };
// Some mistakes cannot be typed: a sketch reaching DrawTools through `unknown` (as a JS sketch would).
const loose = (x: unknown): never => {
  // eslint-disable-next-line no-restricted-syntax -- the checklist feeds values the types forbid, as an untyped sketch would
  return x as never;
};
let kept: DrawTools | undefined;
let keptSymbol: DrawingSymbol | undefined;

export const CASES: readonly DevLoopCase[] = [
  {
    id: "stale-symbol",
    mistake: "a symbol body reads model state that is not in its deps",
    channel: "warning",
    names: [/symbol "swatch"/, /deps/, /rect #1/, CASE_FILE],
    ticks: 3,
    update: (m, msg) => (msg.type === "tick" ? { ...m, color: msg.tick >= 1 ? "#e63946" : m.color } : m),
    draw: (d, m) => d.use(d.symbol({ key: "swatch", width: 20, height: 20 }, () => d.rect(0, 0, 20, 20, { fill: m.color })), 10, 10),
  },
  {
    id: "shared-key",
    mistake: "two different drawings under one symbol key with equal deps",
    channel: "warning",
    names: [/symbol "icon"/, /two drawings share the key/, CASE_FILE],
    draw: (d) => {
      return [
        d.use(d.symbol({ key: "icon", width: 20, height: 20 }, () => d.rect(0, 0, 20, 20, fill)), 10, 10),
        d.use(d.symbol({ key: "icon", width: 20, height: 20 }, () => d.circle(10, 10, 10, fill)), 40, 10),
      ];
    },
  },
  {
    id: "deps-every-tick",
    mistake: "a symbol whose deps (or size) change every tick, so it records every tick",
    channel: "warning",
    names: [/symbol "bar"/, /every draw/, CASE_FILE],
    ticks: 36,
    draw: (d, m) => d.use(d.symbol({ key: "bar", width: 20 + m.t, height: 10, deps: [m.t] }, () => d.rect(0, 0, 20 + m.t, 10, fill)), 10, 10),
  },
  {
    id: "nan-coordinate",
    mistake: "a NaN coordinate (an undefined value in arithmetic)",
    channel: "error",
    names: [/rect/, /\by\b/, /NaN/],
    draw: (d, m) => d.rect(10, Number(Reflect.get(m, "missing")) * 2, 20, 20, fill),
  },
  {
    id: "infinite-radius",
    mistake: "an Infinity size (a division by zero)",
    channel: "error",
    names: [/circle/, /radius/, /Infinity/],
    draw: (d, m) => d.circle(50, 50, 10 / (m.t - m.t), fill),
  },
  {
    id: "nan-point",
    mistake: "a NaN in a point list",
    channel: "error",
    names: [/curve/, /points\[1]/, /NaN/],
    draw: (d) => d.curve([[0, 0], [Number.NaN, 4], [9, 9]], false, { stroke: "#000", strokeWidth: 2 }),
  },
  {
    id: "nan-transform",
    mistake: "a NaN in a group transform",
    channel: "error",
    names: [/group/, /rotate/, /NaN/],
    draw: (d) => d.group({ rotate: Number.NaN }, d.rect(0, 0, 10, 10, fill)),
  },
  {
    id: "negative-radius",
    mistake: "a negative radius",
    channel: "error",
    names: [/circle/, /radius/, /-5/],
    draw: (d) => d.circle(20, 20, -5, fill),
  },
  {
    id: "zero-size",
    mistake: "a zero-width rectangle (draws nothing, as Canvas2D)",
    channel: "none",
    names: [],
    draw: (d) => d.rect(10, 10, 0, 20, fill),
  },
  {
    id: "unknown-brush",
    mistake: "an unknown brush name",
    channel: "error",
    names: [/brush/, /"pen"/, /ink/],
    draw: (d) => d.line(0, 0, 50, 50, { stroke: "#000", strokeWidth: 3, brush: loose("pen") }),
  },
  {
    id: "unknown-blend",
    mistake: "an unknown blend name",
    channel: "error",
    names: [/blend/, /"lighter-ish"/, /multiply/],
    draw: (d) => d.rect(0, 0, 10, 10, { fill: "#000", blend: loose("lighter-ish") }),
  },
  {
    id: "unknown-effect",
    mistake: "an unknown effect name",
    channel: "error",
    names: [/effect/, /"blurr"/, /blur/],
    draw: (d) => d.group({ effects: loose({ blurr: 2 }), isolate: true }, d.rect(0, 0, 10, 10, fill)),
  },
  {
    id: "unknown-style-key",
    mistake: "a misspelt style key",
    channel: "error",
    names: [/rect/, /"colour"/, /fill/],
    draw: (d) => d.rect(0, 0, 10, 10, loose({ colour: "#000" })),
  },
  {
    id: "bad-color",
    mistake: "a color string that does not parse",
    channel: "error",
    names: [/rect/, /fill/, /"#ggg"/, CASE_FILE],
    draw: (d) => d.rect(0, 0, 10, 10, { fill: "#ggg" }),
  },
  {
    id: "bad-effect-color",
    mistake: "a glow color that does not parse",
    channel: "error",
    names: [/glow/, /"warm yellow"/, CASE_FILE],
    draw: (d) => d.group({ effects: { glow: { blur: 4, color: "warm yellow" } } }, d.rect(0, 0, 10, 10, fill)),
  },
  {
    id: "view-after-draw",
    mistake: "keeping DrawTools and drawing with them after draw returned (in update)",
    channel: "error",
    names: [/d\.rect/, /outside draw/],
    ticks: 2,
    update: (m, msg) => {
      if (msg.type === "tick" && msg.tick === 1) kept?.rect(0, 0, 10, 10, fill);
      return m;
    },
    draw: (d) => {
      kept = d;
      return d.rect(0, 0, 5, 5, fill);
    },
  },
  {
    id: "old-symbol",
    mistake: "placing a DrawingSymbol kept from an earlier draw",
    channel: "error",
    names: [/use/, /symbol "dot"/, /earlier draw/, /d\.symbol/],
    ticks: 2,
    draw: (d) => {
      keptSymbol ??= d.symbol({ key: "dot", width: 10, height: 10 }, () => d.circle(5, 5, 5, fill));
      return d.use(keptSymbol, 10, 10);
    },
  },
  {
    id: "throw-in-group",
    mistake: "a group body that throws",
    channel: "error",
    names: [/tick 0/, /draw/, /boom in group/, CASE_FILE],
    ticks: 2,
    draw: (d, m) => d.group({ isolate: true }, ((): Drawing => {
      if (m.t === 1) throw new RangeError("boom in group");
      return d.rect(0, 0, 10, 10, fill);
    })()),
  },
  {
    id: "throw-in-update",
    mistake: "update throws",
    channel: "error",
    names: [/tick 2/, /update/, /boom in update/, CASE_FILE],
    ticks: 4,
    update: (m, msg) => {
      if (msg.type === "tick" && msg.tick === 2) throw new TypeError("boom in update");
      return msg.type === "tick" ? { ...m, t: m.t + 1 } : m;
    },
    draw: (d) => d.rect(0, 0, 10, 10, fill),
  },
  {
    id: "async-draw",
    mistake: "an async draw (returns a Promise)",
    channel: "error",
    names: [/draw/, /Promise/, /synchronous/],
    noSketchLine: "the Promise is found after draw has returned, so no sketch frame is on the stack",
    draw: loose(async (d: DrawTools): Promise<Drawing> => {
      await Promise.resolve();
      return d.rect(0, 0, 10, 10, fill);
    }),
  },
  {
    id: "mutate-model",
    mistake: "draw changes the model",
    channel: "error",
    names: [/draw/, /read only property 't'/, /model is frozen/, CASE_FILE],
    draw: (d, m) => {
      const writable: { t: number } = loose(m);
      writable.t = 99;
      return d.rect(0, 0, 10, 10, fill);
    },
  },
  {
    id: "undeclared-param",
    mistake: "reading a param that is not declared",
    channel: "error",
    names: [/params\.speed/, /declared: size/, CASE_FILE],
    params: { size: { type: "number", min: 1, max: 10, default: 4 } },
    draw: (...[d, , p]) => d.circle(20, 20, 4 * Number(p["speed"] ?? 1), fill),
  },
  {
    id: "undeclared-control",
    mistake: "a control for a param that is not declared",
    channel: "error",
    names: [/control\("speed"\)/, /no param named "speed"/],
    draw: (d) => {
      d.control("speed", { x: 0, y: 0, w: 100 });
      return null;
    },
  },
  {
    id: "log-in-symbol",
    mistake: "d.log inside a symbol body",
    channel: "error",
    names: [/d\.log/, /symbol "p"/, /cache/, CASE_FILE],
    draw: (d) => d.use(d.symbol({ key: "p", width: 10, height: 10 }, () => {
      d.log("hi");
      return null;
    }), 0, 0),
  },
  {
    id: "function-dep",
    mistake: "a function in a symbol's deps",
    channel: "error",
    names: [/symbol "p"/, /deps\[0]/, /function/],
    draw: (d) => d.use(d.symbol({ key: "p", width: 10, height: 10, deps: [() => 1] }, () => d.rect(0, 0, 1, 1, fill)), 0, 0),
  },
  {
    id: "smudge-with-effects",
    mistake: "a smudge brush with effects",
    channel: "error",
    names: [/line/, /smudge/, /effects/, /group/],
    draw: (d) => d.line(0, 0, 40, 40, { stroke: "#000", strokeWidth: 8, brush: "smudge", effects: { blur: 2 } }),
  },
  {
    id: "light-unlit",
    mistake: "a light outside any lit group",
    channel: "warning",
    names: [/light point/, /outside any lit group/, CASE_FILE],
    draw: (d) => d.light({ kind: "point", at: [20, 20] }),
  },
  {
    id: "lit-no-light",
    mistake: "a lit group with no light in it",
    channel: "warning",
    names: [/lit group/, /no light/, /ambient/, CASE_FILE],
    draw: (d) => d.group({ lighting: {} }, d.rect(0, 0, 40, 40, fill)),
  },
  {
    id: "material-unlit",
    mistake: "a material outside a lit group (ignored silently by design, R8)",
    channel: "none",
    names: [],
    draw: (d) => d.rect(0, 0, 40, 40, { ...fill, material: { shine: 0.5 } }),
  },
  {
    id: "unknown-font",
    mistake: "text in a font that is not loaded",
    channel: "warning",
    names: [/font/, /"Comic Neuee"/, CASE_FILE],
    draw: (d) => d.text("hello", { x: 10, y: 20 }, { fontFamily: "Comic Neuee", fontSize: 14 }),
  },
  {
    id: "transparent-pixels",
    mistake: "a pixels fill that writes color but leaves alpha 0",
    channel: "warning",
    names: [/pixels "field"/, /transparent/, CASE_FILE],
    draw: (d) => d.use(d.pixels({ key: "field", width: 4, height: 4 }, ({ data }) => {
      for (let i = 0; i < data.length; i += 4) data[i] = 255;
    }), 0, 0),
  },
  {
    id: "pixels-replaced",
    mistake: "a pixels fill that replaces image.data instead of writing into it",
    channel: "error",
    names: [/pixels "field"/, /data/, /write into/],
    draw: (d) => d.use(d.pixels({ key: "field", width: 4, height: 4 }, (image) => {
      Reflect.set(image, "data", new Uint8ClampedArray(8).fill(255));
    }), 0, 0),
  },
  {
    id: "huge-canvas",
    mistake: "a canvas wider than the GPU's largest texture (9000 px)",
    channel: "error",
    names: [/render/, /canvas/, /9000/, /8192/],
    noSketchLine: "the render runs after draw has returned",
    size: { width: 9000, height: 20 },
    draw: (d) => d.rect(0, 0, 9000, 20, fill),
  },
  {
    id: "huge-symbol",
    mistake: "a very large plain symbol (40000×40000), mostly off the canvas",
    channel: "none",
    names: [],
    draw: (d) => d.use(d.symbol({ key: "sky", width: 40_000, height: 40_000 }, () => d.rect(0, 0, 40_000, 40_000, fill)), -100, -100),
  },
  {
    id: "zero-size-symbol",
    mistake: "a symbol with a zero width (a size from a measurement that came back 0)",
    channel: "error",
    names: [/symbol "label"/, /width/, /> 0/, /got 0/, CASE_FILE],
    draw: (d) => d.use(d.symbol({ key: "label", width: 0, height: 10 }, () => d.rect(0, 0, 1, 1, fill)), 0, 0),
  },
  {
    id: "same-key-sizes",
    mistake: "one symbol key asked for at two sizes in a tick (two versions, by design)",
    channel: "none",
    names: [],
    outline: [/use symbol "tile" at \(10,0\)/, /use symbol "tile" at \(20,0\)/, /^symbol "tile" 10×10\n {2}rect \(0,0\) 10×10/m, /^symbol "tile" 20×10\n {2}rect \(0,0\) 20×10/m],
    draw: (d) => {
      const parts: Drawing[] = [];
      for (const w of [10, 20]) parts.push(d.use(d.symbol({ key: "tile", width: w, height: 10 }, () => d.rect(0, 0, w, 10, fill)), w, 0));
      return parts;
    },
  },
  {
    id: "empty-clip",
    mistake: "a clip with no area (collinear points)",
    channel: "warning",
    names: [/clip/, /no area/, CASE_FILE],
    gap: "warn when a clip has no area on every tick of a run (an animated wipe starts at zero width, so one tick is not a mistake)",
    draw: (d) => d.clip([[0, 0], [20, 0], [40, 0]], d.rect(0, 0, 40, 40, fill)),
  },
  {
    id: "offscreen",
    mistake: "drawing entirely off the canvas (a translate in the wrong units)",
    channel: "warning",
    names: [/^\*\*\[tick 0]\*\* warn: rect lands entirely off the 80×60 canvas on tick 0/m, /\(1000,1000\)–\(1040,1040\)/, CASE_FILE],
    draw: (d) => d.group({ translate: [1000, 1000] }, d.rect(0, 0, 40, 40, fill)),
  },
  {
    id: "point-light-no-at",
    mistake: "a point light without a position",
    channel: "error",
    names: [/light \(point\)/, /at: \[x, y]/, CASE_FILE],
    draw: (d) => d.group({ lighting: {} }, d.light(loose({ kind: "point" }))),
  },
  {
    id: "hatching-no-amount",
    mistake: "hatching without its required amount",
    channel: "error",
    names: [/effects\.hatching\.amount/, /0\.\.1/, /undefined/, CASE_FILE],
    draw: (d) => d.group({ effects: { hatching: loose({ spacing: 6 }) } }, d.rect(0, 0, 40, 40, fill)),
  },
  {
    id: "flat-hatching",
    mistake: "hatching over a group with one flat tone (nothing to hatch)",
    channel: "warning",
    names: [/hatching/, /tone/],
    gap: "the draft's 'no tone variation' warning: read back the histogram pass the renderer already runs and warn when its range is empty",
    draw: (d) => d.group({ effects: { hatching: { amount: 0.8 } } }, d.rect(0, 0, 80, 60, fill)),
  },
  {
    id: "faint-mark",
    mistake: "a brushed mark too faint to see",
    channel: "warning",
    names: [/^\*\*\[tick 0]\*\* warn: faint mark \(line centered at \(38,28\) in canvas coordinates\): peak opacity (?:<1|[0-7])% after paint/m, /gesture: { faint: true }/, CASE_FILE],
    draw: (d) => d.line(5, 5, 70, 50, { stroke: "rgba(0,0,0,0.03)", strokeWidth: 3, brush: "pencil" }),
  },
  {
    id: "missing-glyph",
    mistake: "text with a character the font has no glyph for",
    channel: "warning",
    names: [/no glyph for "\uE000"/, /U\+E000/, CASE_FILE],
    draw: (d) => d.text("a\uE000b", { x: 10, y: 20 }, { fontSize: 14 }),
  },
  {
    id: "skewed-effects",
    mistake: "a blur under a skew (the spike does not support it)",
    channel: "error",
    names: [/skew/, /group/, /not supported/],
    draw: (d) => d.group({ skew: [0.4 * (180 / Math.PI), 0] }, d.group({ effects: { blur: 3 } }, d.rect(10, 10, 20, 20, fill))),
  },
  {
    id: "deep-nesting",
    mistake: "groups with effects nested 30 deep (pass-count blowup)",
    channel: "warning",
    names: [/passes/, /cost/],
    gap: "the transcript prints passes per captured tick but flags nothing; warn above a per-tick pass budget (a number to choose, for example 64) and name the deepest group path",
    draw: (d) => {
      const nest = (n: number): Drawing => {
        const nodes: Drawing[] = [];
        if (n === 0) nodes.push(d.rect(10, 10, 20, 20, fill));
        else nodes.push(d.group({ effects: { blur: 1 } }, nest(n - 1)));
        return nodes;
      };
      return nest(30);
    },
  },
  {
    id: "opacity-out-of-range",
    mistake: "a group opacity above 1 (a percentage)",
    channel: "error",
    names: [/opacity/, /0\.\.1/, /50/],
    draw: (d) => d.group({ opacity: 50, isolate: true }, d.rect(0, 0, 10, 10, fill)),
  },
  // Chunk 3 (dapple-scene-core.subplan.md, Track 3): rows 47 on.
  {
    id: "label-overlap",
    mistake: "two labels drawn over each other",
    channel: "warning",
    names: [/^\*\*\[tick 0]\*\* warn: text "right" overlaps text "left" near \(\d+, \d+\); move one, or place them with d\.textBounds first/m, CASE_FILE],
    draw: (d) => {
      return [
        d.text("left", { x: 10, y: 20 }, { fontSize: 14 }),
        d.text("right", { x: 16, y: 22 }, { fontSize: 14 }),
      ];
    },
  },
  {
    id: "moving-offscreen",
    mistake: "a camera pans toward drawings it never reaches in the run",
    channel: "warning",
    names: [/^\*\*\[tick 2]\*\* warn: 2 lines draw only off the 80×60 canvas while moving, on every tick 0–2: lines \d+:\d+ \(rect\), \d+:\d+ \(circle\) in test\/gpu\/dev-loop\/cases\.ts; a camera that has not reached them, or a wrong sign \(docs\/draw-styles\.md#style\)$/m],
    ticks: 3,
    draw: (d, m) =>
      d.group({ translate: [-10 * m.t, 0] }, [
        d.rect(200, 10, 20, 20, fill),
        d.circle(260, 30, 8, fill),
      ]),
  },
  {
    id: "render-node-path",
    mistake: "a symbol with a blurred group placed under a strong skew, past 2:1 (fails at render)",
    channel: "error",
    names: [/GpuRenderError/, /skew/, /not supported/, /\(at at #1 > use symbol "badge" > group "glow"\)/],
    noSketchLine: "raised while lowering, after draw returned; the node path names where",
    draw: (d) => {
      const badge = d.symbol({ key: "badge", width: 20, height: 20 }, () => d.group({ name: "glow", effects: { blur: 2 } }, d.rect(4, 4, 12, 12, fill)));
      return d.group({ skew: [1.2 * (180 / Math.PI), 0] }, d.use(badge, 10, 10));
    },
  },
  {
    id: "canvas-at-texture-limit",
    mistake: "a canvas exactly as wide as the largest texture, with a stroke across it",
    channel: "none",
    names: [],
    size: { width: 8192, height: 8 },
    draw: (d) => d.line(-50, 4, 8300, 4, { stroke: "#000", strokeWidth: 3, brush: "pencil" }),
  },
  {
    id: "faint-ink",
    mistake: "a translucent ink line too faint to see",
    channel: "warning",
    names: [/^\*\*\[tick 0]\*\* warn: faint mark \(line centered at \(38,28\) in canvas coordinates\): peak opacity (?:<1|[0-7])%/m, CASE_FILE],
    draw: (d) => d.line(5, 5, 70, 50, { stroke: "rgba(0,0,0,0.04)", strokeWidth: 3, brush: "ink" }),
  },
  {
    id: "faint-in-group",
    mistake: "none: an opaque ink line inside a group at 5% opacity (the sketch set the opacity, as a fade does; the check leaves it out)",
    channel: "none",
    names: [],
    draw: (d) => d.group({ opacity: 0.05 }, d.line(5, 5, 70, 50, { stroke: "#000", strokeWidth: 3, brush: "ink" })),
  },
  {
    id: "opaque-marker",
    mistake: "none: an opaque marker line is plainly visible",
    channel: "none",
    names: [],
    draw: (d) => d.line(5, 5, 70, 50, { stroke: "#000", strokeWidth: 6, brush: "marker" }),
  },
  {
    id: "faint-on-purpose",
    mistake: "none: a translucent pencil line marked gesture: { faint: true }",
    channel: "none",
    names: [],
    draw: (d) => d.line(5, 5, 70, 50, { stroke: "rgba(0,0,0,0.03)", strokeWidth: 3, brush: "pencil", gesture: { faint: true } }),
  },
  {
    id: "corner-miss-brushed",
    mistake: "none: a brushed mark whose box crosses the canvas corner while the mark itself misses it (no pixel of it is measured, so it is not faint)",
    channel: "none",
    names: [],
    draw: (d) => d.line(-40, 25, 25, -40, { stroke: "#000", strokeWidth: 4, brush: "marker" }),
  },
  {
    id: "clip-hides-mark",
    mistake: "none: a loose dab of paint just outside the face it is clipped to, near enough to its box (hidden, not faint)",
    channel: "none",
    names: [],
    draw: (d) => d.clip([[10, 10], [40, 10], [40, 50], [10, 50]], [
      d.line(20, 20, 20, 40, { stroke: "#334", strokeWidth: 8, brush: "acrylic" }),
      d.line(46, 20, 46, 40, { stroke: "#334", strokeWidth: 8, brush: "acrylic" }),
    ]),
  },
  {
    id: "clip-corner-hides-mark",
    mistake: "none: a translucent stroke in the empty corner of a triangular clip's box (hidden, not faint)",
    channel: "none",
    names: [],
    draw: (d) => d.clip([[10, 10], [70, 10], [10, 55]], d.line(50, 48, 64, 48, { stroke: "rgba(0,0,0,0.04)", strokeWidth: 3, brush: "ink" })),
  },
  {
    id: "clipped-transparent-mark",
    mistake: "a mark in fully transparent paint that crosses a clip's edge",
    channel: "warning",
    names: [/faint mark \(line centered at \(38,28\) in canvas coordinates\): peak opacity 0% .* The mark is inside a clip/, CASE_FILE],
    draw: (d) => d.clip([[10, 10], [40, 10], [40, 50], [10, 50]], d.line(5, 5, 70, 50, { stroke: "rgba(0,0,0,0)", strokeWidth: 3, brush: "ink" })),
  },
  {
    id: "clipped-transparent-jitter",
    mistake: "the same with a brush whose dabs carry their own colors",
    channel: "warning",
    names: [/faint mark \(line centered at \(38,28\) in canvas coordinates\): peak opacity 0% /, CASE_FILE],
    draw: (d) => d.clip([[10, 10], [40, 10], [40, 50], [10, 50]], d.line(5, 5, 70, 50, { stroke: "rgba(200,40,40,0)", strokeWidth: 6, brush: { preset: "chalk", hueJitter: 20 } })),
  },
  {
    id: "clipped-faint-mark",
    mistake: "a mark too faint to see that a clip also cuts",
    channel: "warning",
    names: [/faint mark \(line centered at \(38,28\) in canvas coordinates\): peak opacity (?:<1|[0-7])% .* The mark is inside a clip/, CASE_FILE],
    draw: (d) => d.clip([[10, 10], [40, 10], [40, 50], [10, 50]], d.line(5, 5, 70, 50, { stroke: "rgba(0,0,0,0.04)", strokeWidth: 3, brush: "ink" })),
  },
  {
    id: "dotting",
    mistake: "a scene painted in dabs shorter than 1.5 of their width, on every tick (the warning comes once per run)",
    channel: "warning",
    // Once: the second tick draws the same dots and does not warn again.
    names: [/^(?![\S\s]*dotting[\S\s]*dotting)[\S\s]*\*\*\[tick 0]\*\* warn: dotting: 100% of 40 brushed marks are shorter than 1\.5× their width/],
    ticks: 2,
    draw: (d) => Array.from({ length: 40 }, (_, i) => d.line(6 + (i % 10) * 7, 6 + Math.floor(i / 10) * 12, 9 + (i % 10) * 7, 6 + Math.floor(i / 10) * 12, { stroke: "#334", strokeWidth: 5, brush: "ink" })),
  },
];
