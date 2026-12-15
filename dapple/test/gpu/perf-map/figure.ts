// `cli perf` benchmark (docs/perf.md, "Measuring in a browser"): a synthetic
// map shaped like a heavy real one. A 2880 × 1800 world under a camera the
// wheel pans and a pinch zooms (zoom levels on the renderer's 2^(1/4) steps),
// drawn as two big kept symbols: ground (blocks, streets, a lake) and
// standing art (about 36,000 calls: houses with roofs, trees, labels).
// 600 walkers move every frame. A click opens a Markdown card
// (`d.popup`) at that spot; the `cmd` text param stands in for a page that
// streams params.
//
//   pnpm cli perf test/gpu/perf-map --script test/gpu/perf-map/steps.json
import type { AcceptsDecl, DeepReadonly, Drawing, Msg, ParamsDecl, ParamValues, DrawingSymbol, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";
import { hash } from "@ianb/dapple/random";

export const size = { width: 1440, height: 900 };
const params = {
  tiled: { type: "boolean", default: false, label: "standing art in 256-px tiles" },
  cmd: { notify: true, type: "text", default: "", label: "cmd" },
} as const satisfies ParamsDecl;

export const accepts = {
  time: "always",
  pointer: ["drag"],
  html: ["close"],
  wheel: true,
  pinch: true,
  hint: "Scroll to pan, pinch to zoom",
  params,
} as const satisfies AcceptsDecl;

const WORLD = { w: 2880, h: 1800 } as const;
const TILE = 256;
const ZOOMS = [0.5, Math.SQRT1_2, 1, Math.SQRT2, 2, 2 * Math.SQRT2, 4];

// Deterministic data, made once when the module loads: item i's k-th number in 0..1.
const rnd = (i: number, k: number): number => hash(i, k, 7);
interface House { x: number; y: number; w: number; h: number; c: string }
interface Tree { x: number; y: number; r: number; c: string }
const COLORS = ["#e7b98a", "#d9a6a0", "#c9c2a0", "#b7c7d9", "#e2d1a8"];
const GREENS = ["#5d8a4a", "#6f9a55", "#4f7a43", "#7ba862"];
const HOUSES: House[] = Array.from({ length: 8000 }, (_, i) => ({ x: rnd(i, 0) * WORLD.w, y: rnd(i, 1) * WORLD.h, w: 8 + rnd(i, 2) * 14, h: 8 + rnd(i, 3) * 12, c: COLORS[Math.floor(rnd(i, 4) * COLORS.length)] ?? "#ccc" }));
const TREES: Tree[] = Array.from({ length: 20_000 }, (_, i) => ({ x: rnd(i, 10) * WORLD.w, y: rnd(i, 11) * WORLD.h, r: 2 + rnd(i, 12) * 4, c: GREENS[Math.floor(rnd(i, 13) * GREENS.length)] ?? "#585" }));
const LABELS = Array.from({ length: 300 }, (_, i) => ({ x: rnd(i, 20) * WORLD.w, y: rnd(i, 21) * WORLD.h, t: `Street ${String(i + 1)}` }));
const BLOCKS = Array.from({ length: 1200 }, (_, i) => {
  const x = rnd(i, 30) * WORLD.w;
  const y = rnd(i, 31) * WORLD.h;
  return Array.from({ length: 6 }, (__, k): [number, number] => [x + Math.cos(k) * (20 + rnd(i, 32 + k) * 30), y + Math.sin(k) * (20 + rnd(i, 40 + k) * 30)]);
});
const STREETS = Array.from({ length: 160 }, (_, i) => (i < 80 ? [i * 36, 0, i * 36 + rnd(i, 50) * 40, WORLD.h] : [0, (i - 80) * 22.5, WORLD.w, (i - 80) * 22.5 + rnd(i, 50) * 40]));
const WALKERS = Array.from({ length: 600 }, (_, i) => ({ x: rnd(i, 60) * WORLD.w, y: rnd(i, 61) * WORLD.h, a: rnd(i, 62) * Math.PI * 2, s: 10 + rnd(i, 63) * 20 }));

export interface Model {
  readonly t: number;
  readonly z: number;
  readonly cx: number;
  readonly cy: number;
  readonly pinch: number;
  readonly card: { readonly x: number; readonly y: number } | undefined;
  readonly press: { readonly x: number; readonly y: number; readonly moved: boolean } | undefined;
  readonly cmds: number;
}

function clamp(m: Model): Model {
  const hw = size.width / 2 / m.z;
  const hh = size.height / 2 / m.z;
  return { ...m, cx: Math.max(hw, Math.min(WORLD.w - hw, m.cx)), cy: Math.max(hh, Math.min(WORLD.h - hh, m.cy)) };
}

const toWorld = (m: Model, x: number, y: number): [number, number] => [(x - size.width / 2) / m.z + m.cx, (y - size.height / 2) / m.z + m.cy];

export function init(): Model {
  return clamp({ t: 0, z: 0.5, cx: WORLD.w / 2, cy: WORLD.h / 2, pinch: 1, card: undefined, press: undefined, cmds: 0 });
}

function zoomTo(m: Model, at: { x: number; y: number; k: number }): Model {
  const i = ZOOMS.indexOf(m.z);
  const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + (at.k > 1 ? 1 : -1)))] ?? m.z;
  const [wx, wy] = toWorld(m, at.x, at.y);
  return clamp({ ...m, z: next, pinch: 1, cx: wx - (at.x - size.width / 2) / next, cy: wy - (at.y - size.height / 2) / next });
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick":
      return { ...model, t: msg.t };
    case "wheel":
      u.handled("pan");
      return clamp({ ...model, cx: model.cx + msg.dx / model.z, cy: model.cy + msg.dy / model.z });
    case "pinch": {
      u.handled("zoom");
      const acc = model.pinch * msg.scale;
      return acc > 1 / 1.19 && acc < 1.19 ? { ...model, pinch: acc } : zoomTo(model, { x: msg.x, y: msg.y, k: acc });
    }
    case "pointer": {
      if (msg.phase === "down") return { ...model, press: { x: msg.x, y: msg.y, moved: false } };
      const p = model.press;
      if (p === undefined) return model;
      if (msg.phase === "move") {
        const moved = p.moved || Math.hypot(msg.x - p.x, msg.y - p.y) > 4;
        return clamp({ ...model, cx: model.cx - (msg.x - p.x) / model.z, cy: model.cy - (msg.y - p.y) / model.z, press: { x: msg.x, y: msg.y, moved } });
      }
      if (msg.phase === "up" && !p.moved && msg.cancelled !== true) {
        const [x, y] = toWorld(model, msg.x, msg.y);
        return { ...model, press: undefined, card: { x, y } };
      }
      return { ...model, press: undefined };
    }
    case "html":
      return msg.event === "close" ? { ...model, card: undefined } : model;
    case "param":
      return msg.name === "cmd" ? { ...model, cmds: model.cmds + 1 } : model;
  }
}

const ground = (d: DrawTools): DrawingSymbol =>
  d.symbol({ key: "ground", width: WORLD.w, height: WORLD.h }, () => [
    d.background("#efe6d2"),
    d.ellipse(1900, 1100, 260, 160, { fill: "#8fc3e0", stroke: "#5f8fb0", strokeWidth: 3 }),
    BLOCKS.map((pts) => d.polygon(pts, { fill: "#e3d6b8", stroke: "#cbb994", strokeWidth: 1 })),
    STREETS.map(([x0 = 0, y0 = 0, x1 = 0, y1 = 0]) => d.line(x0, y0, x1, y1, { stroke: "#ffffff", strokeWidth: 7 })),
  ]);

function standingArt(d: DrawTools, box: { x0: number; y0: number; x1: number; y1: number } | undefined): Drawing {
  const inside = (x: number, y: number, pad: number): boolean => box === undefined || (x + pad > box.x0 && x - pad < box.x1 && y + pad > box.y0 && y - pad < box.y1);
  return [
    HOUSES.filter((h) => inside(h.x, h.y, 24)).map((h) => [
      d.rect(h.x, h.y, h.w, h.h, { fill: h.c, stroke: "#6b5b4b", strokeWidth: 0.8 }),
      d.polygon([[h.x - 1, h.y], [h.x + h.w / 2, h.y - h.h * 0.5], [h.x + h.w + 1, h.y]], { fill: "#9a5b45" }),
    ]),
    TREES.filter((t) => inside(t.x, t.y, 8)).map((t) => d.circle(t.x, t.y, t.r, { fill: t.c })),
    LABELS.filter((l) => inside(l.x, l.y, 60)).map((l) => d.text(l.t, { x: l.x, y: l.y }, { fontSize: 11, fill: "#3b3226" })),
  ];
}

function standing(d: DrawTools, tiled: boolean): Drawing {
  if (!tiled) return d.use(d.symbol({ key: "standing" }, () => standingArt(d, undefined)), 0, 0);
  const out: Drawing[] = [];
  for (let ty = 0; ty < WORLD.h; ty += TILE)
    for (let tx = 0; tx < WORLD.w; tx += TILE) {
      const box = { x0: tx, y0: ty, x1: tx + TILE, y1: ty + TILE };
      out.push(d.use(d.symbol({ key: "standing-tile", deps: [tx, ty] }, () => d.clip([[tx, ty], [tx + TILE, ty], [tx + TILE, ty + TILE], [tx, ty + TILE]], standingArt(d, box))), 0, 0));
    }
  return out;
}

export function draw(d: DrawTools, model: DeepReadonly<Model>, p: ParamValues<typeof params>): RootDrawing {
  const walkers = WALKERS.map((w) => {
    const distance = (model.t * w.s) % 400;
    return d.circle(w.x + Math.cos(w.a) * distance, w.y + Math.sin(w.a) * distance, 2.5, { fill: "#2b4c7e" });
  });
  const card = model.card;
  return [
    d.background("#d8d0bf"),
    d.group({ translate: [size.width / 2 - model.cx * model.z, size.height / 2 - model.cy * model.z], scale: model.z }, [
      d.use(ground(d), 0, 0),
      standing(d, p.tiled),
      walkers,
      card !== undefined && d.popup("card", { x: card.x, y: card.y }, `### A place\nAt **${card.x.toFixed(0)}, ${card.y.toFixed(0)}**.\n\n- built long ago\n- [a link](https://example.org)`, { side: "top", maxWidth: 260, close: true }),
    ]),
    d.text(`zoom ${model.z.toFixed(2)} · cmds ${String(model.cmds)}`, { x: 10, y: 10 }, { fontSize: 13, fill: "#333" }),
  ];
}
