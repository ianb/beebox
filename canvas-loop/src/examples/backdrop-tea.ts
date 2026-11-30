// A still backdrop under a moving scene (docs/stills.md): a meadow twice the
// canvas's size that a drag pans, with a boat that sails under a bridge.
//
//   - `export const stills` declares the meadow: a size and a `draw` that
//     reads only module constants. It paints every pixel, holds no text and
//     no names, and stays inside its rectangle.
//   - `draw` returns the frame shape an under placement needs: the
//     background, the placement alone in the camera's `v.at`, then one plain
//     `v.group` holding everything else.
//   - the boat moves, so it is on the canvas. The bridge never moves, but the
//     boat passes behind it, so it is on the canvas too, drawn after the boat.
//     The label is text, so it is on the canvas.
//
// A run and `examples check` draw the still live. A host that has built its
// image shows the image beneath the canvas instead; the frame is the same.
//
// The events file drags the meadow left while the boat sails, then waits for
// the boat to moor.
import type { DeepReadonly, Msg, PointerMsg, RootDrawing, StillView, StillsDecl, Util, View } from "@ianbicking/canvas-loop";
import { rng } from "@ianbicking/canvas-loop/random";

export const canvas = { width: 480, height: 320 };

/** The meadow's size: world units, and the still's units. */
const WORLD = { w: 960, h: 640 } as const;
const GRASS = "#a7c98b";
const RIVER = { y: 290, h: 70 } as const;
const BRIDGE = { x: 520, w: 60 } as const;
/** The boat's trip along the river: from `from` to `to` (world x) in `seconds`. */
const TRIP = { from: 160, to: 720, seconds: 4 } as const;

/** Grass tufts, placed once from a seeded generator: the still reads them and nothing changes them. */
const TUFTS: readonly (readonly [number, number])[] = (() => {
  const random = rng(7);
  return Array.from({ length: 160 }, (): readonly [number, number] => [random() * WORLD.w, random() * WORLD.h]);
})();

function meadow(v: StillView): RootDrawing {
  return [
    v.rect(0, 0, WORLD.w, WORLD.h, { fill: GRASS }),
    v.rect(60, 40, 300, 180, { fill: "#b9d59c" }),
    v.rect(640, 420, 260, 170, { fill: "#98bd7c" }),
    TUFTS.map(([x, y]) => v.circle(x, y, 3, { fill: "#7fa867" })),
    v.rect(BRIDGE.x + 10, 0, BRIDGE.w - 20, WORLD.h, { fill: "#d9c9a3" }),
    v.rect(0, RIVER.y, WORLD.w, RIVER.h, { fill: "#6fb1d6" }),
    v.line(0, RIVER.y + 22, WORLD.w, RIVER.y + 22, { stroke: "#8fc6e4", weight: 3 }),
    v.line(0, RIVER.y + 50, WORLD.w, RIVER.y + 50, { stroke: "#8fc6e4", weight: 3 }),
  ];
}

export const stills = {
  meadow: { width: WORLD.w, height: WORLD.h, draw: meadow },
} satisfies StillsDecl;

export interface Model {
  /** The world point at the canvas's top left. */
  x: number;
  y: number;
  /** Seconds the boat has sailed, up to the trip's length. */
  t: number;
  /** A drag in progress: where the pointer last was, in canvas pixels. */
  drag: { px: number; py: number } | undefined;
}

/** The camera kept inside the meadow. */
function clamp(m: Model): Model {
  return { ...m, x: Math.min(Math.max(m.x, 0), WORLD.w - canvas.width), y: Math.min(Math.max(m.y, 0), WORLD.h - canvas.height) };
}

export function init(): Model {
  return { x: 100, y: 160, t: 0, drag: undefined };
}

function onPointer(model: DeepReadonly<Model>, msg: PointerMsg, u: Util): Model {
  switch (msg.phase) {
    case "down":
      u.handled("grab");
      return { ...model, drag: { px: msg.x, py: msg.y } };
    case "move": {
      const { drag } = model;
      if (drag === undefined) return model;
      u.handled("pan");
      return clamp({ ...model, x: model.x - (msg.x - drag.px), y: model.y - (msg.y - drag.py), drag: { px: msg.x, py: msg.y } });
    }
    case "up":
      if (model.drag === undefined) return model;
      u.handled("release");
      return { ...model, drag: undefined };
    case "leave":
      return model.drag === undefined ? model : { ...model, drag: undefined };
  }
}

export function update(model: DeepReadonly<Model>, msg: Msg, u: Util): Model {
  switch (msg.type) {
    case "tick":
      // The boat has moored: the same model, so nothing redraws.
      return model.t >= TRIP.seconds ? model : { ...model, t: Math.min(msg.t, TRIP.seconds) };
    case "pointer":
      return onPointer(model, msg, u);
    case "key":
    case "wheel":
    case "pinch":
    case "param":
    case "trigger":
    case "html":
      return model;
  }
}

/** The boat's world x after `t` seconds: it eases out of the start and into the mooring. */
function boatX(t: number): number {
  const k = t / TRIP.seconds;
  return TRIP.from + (TRIP.to - TRIP.from) * k * k * (3 - 2 * k);
}

function boat(v: View, x: number): RootDrawing {
  const y = RIVER.y + RIVER.h / 2;
  return v.at({ translate: [x, y] }, [
    v.polygon([[-26, 0], [26, 0], [18, 12], [-18, 12]], { fill: "#8b5e3c" }),
    v.line(0, 0, 0, -34, { stroke: "#4a3424", weight: 3 }),
    v.polygon([[3, -32], [3, -4], [24, -4]], { fill: "#fdf6e3" }),
  ]);
}

function bridge(v: View): RootDrawing {
  const top = RIVER.y - 12;
  const bottom = RIVER.y + RIVER.h + 12;
  return [
    v.rect(BRIDGE.x, top, BRIDGE.w, bottom - top, { fill: "#c8b48a" }),
    v.line(BRIDGE.x, top, BRIDGE.x, bottom, { stroke: "#7a6a4a", weight: 4 }),
    v.line(BRIDGE.x + BRIDGE.w, top, BRIDGE.x + BRIDGE.w, bottom, { stroke: "#7a6a4a", weight: 4 }),
    v.text("Bridge", { x: BRIDGE.x + BRIDGE.w / 2, y: top - 8 }, { size: 14, fill: "#3b3a2a", align: "center", valign: "bottom" }),
  ];
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const camera = { translate: [-model.x, -model.y] } as const;
  return [
    v.background(GRASS),
    v.at(camera, v.place(v.still("meadow"), 0, 0, { under: true })),
    v.group({}, v.at(camera, [boat(v, boatX(model.t)), bridge(v)])),
  ];
}
