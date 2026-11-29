// A map that pans by the scroll wheel and zooms by a pinch (docs/input-messages.md):
//
//   - `export const gestures` takes the wheel and pinch. In a page the pinch
//     always reaches the figure; the wheel only after a click on it, so the
//     page scrolls past it until then.
//   - the camera is the model: `x`, `y` (the world point at the canvas's top
//     left) and `zoom`. A wheel moves it by `dx`, `dy` canvas pixels; a pinch
//     scales `zoom` about the pinch's point, keeping the world point under it
//     still. Both clamp, so the map's edges stay in view.
//   - a click on the park (named `park`) marks it; a cancelled release does
//     not count as a click.
//
// The events file pans with `wheel` lines, zooms with a `pinch` aimed at the
// park by `"target"`, then clicks it.
import type { DeepReadonly, GesturesDecl, Msg, PointerMsg, RootDrawing, Util, View } from "@ianbicking/canvas-loop";

export const canvas = { width: 480, height: 320 };

export const gestures: GesturesDecl = { use: ["wheel", "pinch"], hint: "Scroll to move, pinch to zoom" };

/** The map's size in world units. */
const WORLD = { w: 1200, h: 800 } as const;
const ZOOM = { min: 0.4, max: 4 } as const;
const PARK = { x: 520, y: 300, w: 220, h: 160 } as const;
const BLOCKS: readonly (readonly [number, number, number, number])[] = [
  [80, 80, 260, 140], [400, 60, 180, 120], [820, 90, 280, 160], [90, 360, 200, 220],
  [840, 360, 240, 180], [120, 640, 340, 110], [560, 560, 220, 170], [900, 620, 200, 120],
];

export interface Model {
  x: number;
  y: number;
  zoom: number;
  picked: boolean;
  /** A press began on the park and has not been released: its release is a click. */
  pressing: boolean;
}

/** The camera kept so the canvas never shows past the map's edges (centered when the map is smaller than the view). */
function clamp(m: Model): Model {
  const viewW = canvas.width / m.zoom;
  const viewH = canvas.height / m.zoom;
  const fit = (at: number, view: number, size: number): number => (view >= size ? (size - view) / 2 : Math.min(Math.max(at, 0), size - view));
  return { ...m, x: fit(m.x, viewW, WORLD.w), y: fit(m.y, viewH, WORLD.h) };
}

export function init(): Model {
  return clamp({ x: 300, y: 150, zoom: 1, picked: false, pressing: false });
}

/**
 * A click on the park marks it: a press that began on the park and is
 * released on it. A release the browser took (`cancelled`) is not a click.
 */
function onPointer(model: DeepReadonly<Model>, msg: PointerMsg, u: Util): Model {
  if (msg.phase === "down") {
    const onPark = msg.targets.includes("park");
    if (onPark) u.handled("press-park");
    return onPark === model.pressing ? model : { ...model, pressing: onPark };
  }
  if (msg.phase !== "up" || !model.pressing) return model;
  const released = { ...model, pressing: false };
  if (msg.cancelled === true || !msg.targets.includes("park")) return released;
  u.handled("pick-park");
  return { ...released, picked: !model.picked };
}

export function update(model: DeepReadonly<Model>, msg: Msg, u: Util): Model {
  switch (msg.type) {
    case "wheel":
      u.handled("pan");
      return clamp({ ...model, x: model.x + msg.dx / model.zoom, y: model.y + msg.dy / model.zoom });
    case "pinch": {
      const zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, model.zoom * msg.scale));
      // The world point under the pinch stays under it.
      const wx = model.x + msg.x / model.zoom;
      const wy = model.y + msg.y / model.zoom;
      u.handled("zoom");
      return clamp({ ...model, zoom, x: wx - msg.x / zoom, y: wy - msg.y / zoom });
    }
    case "pointer":
      return onPointer(model, msg, u);
    case "tick":
    case "key":
    case "param":
    case "trigger":
    case "html":
      return model;
  }
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  // Drawn under the camera each frame, not as one picture: a picture this large, scaled, is drawn again at each zoom step.
  return [
    v.background("#e2e8f0"),
    v.at({ translate: [-model.x * model.zoom, -model.y * model.zoom], scale: model.zoom }, [
      v.rect(0, 0, WORLD.w, WORLD.h, { fill: "#f8fafc" }),
      ...Array.from({ length: WORLD.w / 100 + 1 }, (_, i) => v.line(i * 100, 0, i * 100, WORLD.h, { stroke: "#cbd5e1", weight: 1 })),
      ...Array.from({ length: WORLD.h / 100 + 1 }, (_, i) => v.line(0, i * 100, WORLD.w, i * 100, { stroke: "#cbd5e1", weight: 1 })),
      ...BLOCKS.map(([x, y, w, h]) => v.roundRect(x, y, w, h, 8, { fill: "#94a3b8" })),
      v.roundRect(PARK.x, PARK.y, PARK.w, PARK.h, 16, { fill: model.picked ? "#16a34a" : "#86efac", stroke: "#15803d", weight: 3, name: "park" }),
      v.text("Park", { x: PARK.x + PARK.w / 2, y: PARK.y + PARK.h / 2 }, { size: 22, fill: "#14532d", align: "center", valign: "middle" }),
    ]),
    v.text(`zoom ${model.zoom.toFixed(2)}`, { x: 10, y: 10 }, { size: 13, fill: "#334155" }),
  ];
}
