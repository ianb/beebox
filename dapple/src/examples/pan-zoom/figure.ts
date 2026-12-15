// A map that pans by dragging or the scroll wheel and zooms by a pinch (docs/input-messages.md):
//
//   - `accepts.wheel` and `accepts.pinch` take the wheel and pinch. In a page the pinch
//     always reaches the figure; the wheel only after a click on it, so the
//     page scrolls past it until then.
//   - the camera is the model: `x`, `y` (the world point at the canvas's top
//     left) and `zoom`. A wheel moves it by `dx`, `dy` canvas pixels; a pinch
//     scales `zoom` about the pinch's point, keeping the world point under it
//     still. Both clamp, so the map's edges stay in view.
//   - a drag pans: each move shifts the camera by the pointer's movement.
//   - a click on the park (named `park`) marks it; a press that moved (a drag)
//     or a cancelled release does not count as a click.
//
// The inputs file pans with `wheel` lines, zooms with a `pinch` aimed at the
// park by `"target"`, then clicks it.
import type { AcceptsDecl, DeepReadonly, Msg, PointerMsg, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";

export const accepts = {
  pointer: ["drag"],
  wheel: true,
  pinch: true,
  hint: "Drag or scroll to move, pinch to zoom",
} as const satisfies AcceptsDecl;

export const size = { width: 480, height: 320 };


/** A press that moves farther than this, in canvas pixels, is a drag, not a click. */
const CLICK_SLOP = 4;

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
  /** A press that has not been released: where the pointer was last, and how far it has moved in all. */
  drag: { x: number; y: number; moved: number } | null;
}

/** The camera kept so the canvas never shows past the map's edges (centered when the map is smaller than the view). */
function clamp(m: Model): Model {
  const viewW = size.width / m.zoom;
  const viewH = size.height / m.zoom;
  const fit = (at: number, view: number, extent: number): number => (view >= extent ? (extent - view) / 2 : Math.min(Math.max(at, 0), extent - view));
  return { ...m, x: fit(m.x, viewW, WORLD.w), y: fit(m.y, viewH, WORLD.h) };
}

export function init(): Model {
  return clamp({ x: 300, y: 150, zoom: 1, picked: false, pressing: false, drag: null });
}

/**
 * A press starts a drag; each move pans by the pointer's movement. A click on
 * the park marks it: a press that began on the park and is released on it
 * without moving. A release the browser took (`cancelled`) is not a click.
 */
function onPointer(model: DeepReadonly<Model>, msg: PointerMsg, u: UpdateTools<typeof accepts>): Model {
  switch (msg.phase) {
    case "down": {
      const onPark = msg.targets.includes("park");
      u.handled(onPark ? "press-park" : "grab");
      return { ...model, pressing: onPark, drag: { x: msg.x, y: msg.y, moved: 0 } };
    }
    case "move": {
      if (model.drag === null) return model;
      const dx = msg.x - model.drag.x, dy = msg.y - model.drag.y;
      u.handled("drag");
      const drag = { x: msg.x, y: msg.y, moved: model.drag.moved + Math.hypot(dx, dy) };
      return clamp({ ...model, x: model.x - dx / model.zoom, y: model.y - dy / model.zoom, drag });
    }
    case "up": {
      const clicked = model.pressing && model.drag !== null && model.drag.moved <= CLICK_SLOP && msg.cancelled !== true && msg.targets.includes("park");
      const released = { ...model, pressing: false, drag: null };
      if (!clicked) {
        if (model.drag !== null) u.handled("release");
        return released;
      }
      u.handled("pick-park");
      return { ...released, picked: !model.picked };
    }
    case "leave":
      return model.drag === null ? model : { ...model, pressing: false, drag: null };
  }
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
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
  }
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  d.cursor(model.drag === null ? "grab" : "grabbing");
  // Drawn under the camera each tick, not as one symbol: a symbol this large, scaled, is drawn again at each zoom step.
  return [
    d.background("#e2e8f0"),
    d.group({ translate: [-model.x * model.zoom, -model.y * model.zoom], scale: model.zoom }, [
      d.rect(0, 0, WORLD.w, WORLD.h, { fill: "#f8fafc" }),
      ...Array.from({ length: WORLD.w / 100 + 1 }, (_, i) => d.line(i * 100, 0, i * 100, WORLD.h, { stroke: "#cbd5e1", strokeWidth: 1 })),
      ...Array.from({ length: WORLD.h / 100 + 1 }, (_, i) => d.line(0, i * 100, WORLD.w, i * 100, { stroke: "#cbd5e1", strokeWidth: 1 })),
      ...BLOCKS.map(([x, y, w, h]) => d.roundRect(x, y, w, h, 8, { fill: "#94a3b8" })),
      d.roundRect(PARK.x, PARK.y, PARK.w, PARK.h, 16, { fill: model.picked ? "#16a34a" : "#86efac", stroke: "#15803d", strokeWidth: 3, name: "park" }),
      d.text("Park", { x: PARK.x + PARK.w / 2, y: PARK.y + PARK.h / 2 }, { fontSize: 22, fill: "#14532d", align: "center", valign: "middle" }),
    ]),
    d.text(`zoom ${model.zoom.toFixed(2)}`, { x: 10, y: 10 }, { fontSize: 13, fill: "#334155" }),
  ];
}
