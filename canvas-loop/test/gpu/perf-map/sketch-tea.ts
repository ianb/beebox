// `cli perf` benchmark (docs/perf.md, "Measuring in a browser"): a synthetic
// map shaped like a heavy real one. A 2880 × 1800 world under a camera the
// wheel pans and a pinch zooms (zoom levels on the renderer's 2^(1/4) steps),
// drawn as two big kept pictures: ground (blocks, streets, a lake) and
// standing art (about 36,000 calls: houses with roofs, trees, labels). The
// `tiled` param splits the standing art into 256-px tile pictures, each
// holding only what reaches into it, as the real map does to keep panning
// cheap. 600 walkers move every frame; a click opens a Markdown card
// (`v.popup`) at that spot; the `cmd` text param stands in for a page that
// streams params. The `mesh` param turns on the GPU-mesh spike (steps-mesh.json).
//
//   pnpm --dir canvas-loop run cli perf test/gpu/perf-map/sketch-tea.ts --script test/gpu/perf-map/steps.json
import type { DeepReadonly, Drawing, GesturesDecl, Msg, ParamsDecl, ParamValues, Picture, RootDrawing, Util, View } from "@ianbicking/canvas-loop";
import { hash } from "@ianbicking/canvas-loop/random";

export const canvas = { width: 1440, height: 900 };
export const gestures: GesturesDecl = { use: ["wheel", "pinch"], hint: "Scroll to pan, pinch to zoom" };
export const params = {
  tiled: { type: "boolean", default: false, label: "standing art in 256-px tiles" },
  cmd: { type: "text", default: "", label: "cmd" },
  mesh: { type: "boolean", default: false, label: "spike: kept GPU meshes (src/gpu/mesh-*.ts)" },
} as const satisfies ParamsDecl;

const WORLD = { w: 2880, h: 1800 } as const;
const TILE = 256;
const ZOOMS = [0.5, Math.SQRT1_2, 1, Math.SQRT2, 2, 2 * Math.SQRT2, 4];

// Deterministic data, made once when the module loads: item i's k-th number in 0..1.
const rnd = (i: number, k: number): number => hash(i, k, 7);
interface House { x: number; y: number; w: number; h: number; c: string }
interface Tree { x: number; y: number; r: number; c: string }
const COLOURS = ["#e7b98a", "#d9a6a0", "#c9c2a0", "#b7c7d9", "#e2d1a8"];
const GREENS = ["#5d8a4a", "#6f9a55", "#4f7a43", "#7ba862"];
const HOUSES: House[] = Array.from({ length: 8000 }, (_, i) => ({ x: rnd(i, 0) * WORLD.w, y: rnd(i, 1) * WORLD.h, w: 8 + rnd(i, 2) * 14, h: 8 + rnd(i, 3) * 12, c: COLOURS[Math.floor(rnd(i, 4) * COLOURS.length)] ?? "#ccc" }));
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
  const hw = canvas.width / 2 / m.z;
  const hh = canvas.height / 2 / m.z;
  return { ...m, cx: Math.max(hw, Math.min(WORLD.w - hw, m.cx)), cy: Math.max(hh, Math.min(WORLD.h - hh, m.cy)) };
}

const toWorld = (m: Model, x: number, y: number): [number, number] => [(x - canvas.width / 2) / m.z + m.cx, (y - canvas.height / 2) / m.z + m.cy];

export function init(): Model {
  return clamp({ t: 0, z: 0.5, cx: WORLD.w / 2, cy: WORLD.h / 2, pinch: 1, card: undefined, press: undefined, cmds: 0 });
}

function zoomTo(m: Model, at: { x: number; y: number; k: number }): Model {
  const i = ZOOMS.indexOf(m.z);
  const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + (at.k > 1 ? 1 : -1)))] ?? m.z;
  const [wx, wy] = toWorld(m, at.x, at.y);
  return clamp({ ...m, z: next, pinch: 1, cx: wx - (at.x - canvas.width / 2) / next, cy: wy - (at.y - canvas.height / 2) / next });
}

export function update(model: DeepReadonly<Model>, msg: Msg, u: Util<typeof params>): Model {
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
    case "key":
    case "trigger":
      return model;
  }
}

const ground = (v: View): Picture =>
  v.picture({ key: "ground", width: WORLD.w, height: WORLD.h }, () => [
    v.background("#efe6d2"),
    v.ellipse(1900, 1100, 260, 160, { fill: "#8fc3e0", stroke: "#5f8fb0", weight: 3 }),
    BLOCKS.map((pts) => v.polygon(pts, { fill: "#e3d6b8", stroke: "#cbb994", weight: 1 })),
    STREETS.map(([x0 = 0, y0 = 0, x1 = 0, y1 = 0]) => v.line(x0, y0, x1, y1, { stroke: "#ffffff", weight: 7 })),
  ]);

function standingArt(v: View, box: { x0: number; y0: number; x1: number; y1: number } | undefined): Drawing {
  const inside = (x: number, y: number, pad: number): boolean => box === undefined || (x + pad > box.x0 && x - pad < box.x1 && y + pad > box.y0 && y - pad < box.y1);
  return [
    HOUSES.filter((h) => inside(h.x, h.y, 24)).map((h) => [
      v.rect(h.x, h.y, h.w, h.h, { fill: h.c, stroke: "#6b5b4b", weight: 0.8 }),
      v.polygon([[h.x - 1, h.y], [h.x + h.w / 2, h.y - h.h * 0.5], [h.x + h.w + 1, h.y]], { fill: "#9a5b45" }),
    ]),
    TREES.filter((t) => inside(t.x, t.y, 8)).map((t) => v.circle(t.x, t.y, t.r, { fill: t.c })),
    LABELS.filter((l) => inside(l.x, l.y, 60)).map((l) => v.text(l.t, { x: l.x, y: l.y }, { size: 11, fill: "#3b3226" })),
  ];
}

function standing(v: View, tiled: boolean): Drawing {
  if (!tiled) return v.place(v.picture({ key: "standing" }, () => standingArt(v, undefined)), 0, 0);
  const out: Drawing[] = [];
  for (let ty = 0; ty < WORLD.h; ty += TILE)
    for (let tx = 0; tx < WORLD.w; tx += TILE) {
      const box = { x0: tx, y0: ty, x1: tx + TILE, y1: ty + TILE };
      out.push(v.place(v.picture({ key: "standing-tile", deps: [tx, ty] }, () => v.clip([[tx, ty], [tx + TILE, ty], [tx + TILE, ty + TILE], [tx, ty + TILE]], standingArt(v, box))), 0, 0));
    }
  return out;
}

export function draw(v: View, model: DeepReadonly<Model>, p: ParamValues<typeof params>): RootDrawing {
  // Spike switch: the renderer reads it when it lowers this frame (src/gpu/mesh-place.ts `meshOn`).
  Reflect.set(globalThis, "__canvasLoopMesh", p.mesh);
  const walkers = WALKERS.map((w) => {
    const d = (model.t * w.s) % 400;
    return v.circle(w.x + Math.cos(w.a) * d, w.y + Math.sin(w.a) * d, 2.5, { fill: "#2b4c7e" });
  });
  const card = model.card;
  return [
    v.background("#d8d0bf"),
    v.at({ translate: [canvas.width / 2 - model.cx * model.z, canvas.height / 2 - model.cy * model.z], scale: model.z }, [
      v.place(ground(v), 0, 0),
      standing(v, p.tiled),
      walkers,
      card !== undefined && v.popup("card", { x: card.x, y: card.y }, `### A place\nAt **${card.x.toFixed(0)}, ${card.y.toFixed(0)}**.\n\n- built long ago\n- [a link](https://example.org)`, { side: "top", maxWidth: 260, close: true }),
    ]),
    v.text(`zoom ${model.z.toFixed(2)} · cmds ${String(model.cmds)}`, { x: 10, y: 10 }, { size: 13, fill: "#333" }),
  ];
}
