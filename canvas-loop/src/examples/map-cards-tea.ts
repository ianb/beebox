// HTML over a drawing (docs/html-layer.md): a small town that pans and zooms,
// whose places open Markdown cards, with real buttons in a corner.
//
//   - a press on a place (named by its id) opens its card: `v.popup` anchored
//     above the place, inside the camera's `v.at`, so the card follows a pan
//     and hides when the place leaves the view. The model holds which card is
//     open; the card's Markdown holds an https link and a `#msg:` link to the
//     place next door.
//   - `{ type: "html", event: "link", msg }` moves the camera to that place
//     and opens its card; `event: "close"` (the card's × or Esc in it) closes it.
//   - `v.buttons` puts "+", "−" and "Reset" and a "Labels" toggle in the top
//     right corner; each press is `{ type: "html", event: "press", key }`.
//
// The events file opens the library, follows its link to the park, zooms in,
// hides the labels, pans with the wheel, and closes the card.
import type { DeepReadonly, GesturesDecl, HtmlMsg, Msg, PointerMsg, RootDrawing, Util, View } from "@ianbicking/canvas-loop";

export const canvas = { width: 480, height: 320 };

export const gestures: GesturesDecl = { use: ["wheel", "pinch"], hint: "Scroll to move, pinch to zoom" };

const WORLD = { w: 960, h: 640 } as const;
const ZOOM = { min: 0.5, max: 3 } as const;

type PlaceId = "library" | "park" | "pool" | "bakery";

interface Place {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: string;
  readonly label: string;
  readonly card: string;
}

const PLACES: Readonly<Record<PlaceId, Place>> = {
  library: {
    x: 380, y: 210, w: 120, h: 80, color: "#c7a17a", label: "Library",
    card: "### Library\nOpen **9–5**, closed Mondays.\n\n- story time on Saturdays\n- [x] wheelchair ramp\n\n[Opening hours](https://example.org/library) · see [the park next door](#msg:park)",
  },
  park: {
    x: 540, y: 200, w: 200, h: 150, color: "#86efac", label: "Park",
    card: "### Park\nA lawn, a pond and *twelve* benches.\n\n| Path | Length |\n|:-|-:|\n| Loop | 1.2 km |\n| Pond | 0.4 km |\n\n[Map of the paths](https://example.org/park) · the [pool](#msg:pool) is across the road",
  },
  pool: {
    x: 600, y: 420, w: 110, h: 70, color: "#7dd3fc", label: "Pool",
    card: "### Pool\nLanes from 7 am.\n\n> Bring a padlock for the lockers.\n\nNext door: the [bakery](#msg:bakery)",
  },
  bakery: {
    x: 230, y: 420, w: 90, h: 60, color: "#fca5a5", label: "Bakery",
    card: "### Bakery\nRye on Tuesdays, `croissants` daily.\n\nBack to the [library](#msg:library)",
  },
};

const IDS: readonly PlaceId[] = ["library", "park", "pool", "bakery"];
const isPlace = (name: string | undefined): name is PlaceId => name !== undefined && Object.hasOwn(PLACES, name);

export interface Model {
  /** The world point at the canvas's top left, and the zoom. */
  x: number;
  y: number;
  zoom: number;
  open: PlaceId | undefined;
  labels: boolean;
}

function clamp(m: Model): Model {
  const fit = (at: number, view: number, size: number): number => (view >= size ? (size - view) / 2 : Math.min(Math.max(at, 0), size - view));
  return { ...m, x: fit(m.x, canvas.width / m.zoom, WORLD.w), y: fit(m.y, canvas.height / m.zoom, WORLD.h) };
}

/** The camera with `id` in the middle of the canvas. */
function lookAt(m: Model, id: PlaceId): Model {
  const p = PLACES[id];
  return clamp({ ...m, x: p.x + p.w / 2 - canvas.width / m.zoom / 2, y: p.y + p.h / 2 - canvas.height / m.zoom / 2 });
}

/** Zoom by `k` about the canvas's center. */
function zoomBy(m: Model, k: number): Model {
  const zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, m.zoom * k));
  const cx = m.x + canvas.width / m.zoom / 2;
  const cy = m.y + canvas.height / m.zoom / 2;
  return clamp({ ...m, zoom, x: cx - canvas.width / zoom / 2, y: cy - canvas.height / zoom / 2 });
}

export function init(): Model {
  return clamp({ x: 200, y: 120, zoom: 1, open: undefined, labels: true });
}

function onHtml(model: Model, msg: HtmlMsg, u: Util): Model {
  switch (msg.event) {
    case "link":
      if (!isPlace(msg.msg)) return model;
      u.handled(`open-${msg.msg}`);
      return { ...lookAt(model, msg.msg), open: msg.msg };
    case "close":
      u.handled("close-card");
      return { ...model, open: undefined };
    case "press":
      u.handled(msg.key);
      if (msg.key === "zoom-in") return zoomBy(model, 1.5);
      if (msg.key === "zoom-out") return zoomBy(model, 1 / 1.5);
      if (msg.key === "labels") return { ...model, labels: !model.labels };
      return msg.key === "reset" ? init() : model;
  }
}

function onPointer(model: Model, msg: PointerMsg, u: Util): Model {
  if (msg.phase !== "down" || !isPlace(msg.target)) return model;
  u.handled(`open-${msg.target}`);
  return { ...model, open: msg.target };
}

export function update(model: DeepReadonly<Model>, msg: Msg, u: Util): Model {
  switch (msg.type) {
    case "html":
      return onHtml(model, msg, u);
    case "pointer":
      return onPointer(model, msg, u);
    case "wheel":
      u.handled("pan");
      return clamp({ ...model, x: model.x + msg.dx / model.zoom, y: model.y + msg.dy / model.zoom });
    case "pinch": {
      u.handled("zoom");
      const zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, model.zoom * msg.scale));
      const wx = model.x + msg.x / model.zoom;
      const wy = model.y + msg.y / model.zoom;
      return clamp({ ...model, zoom, x: wx - msg.x / zoom, y: wy - msg.y / zoom });
    }
    case "tick":
    case "key":
    case "param":
    case "trigger":
      return model;
  }
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const open = model.open === undefined ? undefined : PLACES[model.open];
  return [
    v.background("#f1ede4"),
    v.at({ translate: [-model.x * model.zoom, -model.y * model.zoom], scale: model.zoom }, [
      v.rect(0, 360, WORLD.w, 30, { fill: "#d6d3d1" }),
      v.rect(500, 0, 26, WORLD.h, { fill: "#d6d3d1" }),
      IDS.map((id) => {
        const p = PLACES[id];
        return [
          v.roundRect(p.x, p.y, p.w, p.h, 10, { fill: p.color, stroke: model.open === id ? "#1e293b" : "#57534e", weight: model.open === id ? 3 : 1.5, name: id }),
          model.labels && v.text(p.label, { x: p.x + p.w / 2, y: p.y + p.h / 2 }, { size: 14, align: "center", valign: "middle", fill: "#1c1917" }),
        ];
      }),
      model.open !== undefined && open !== undefined && v.popup(`card-${model.open}`, { x: open.x + open.w / 2, y: open.y }, open.card, { side: "top", maxWidth: 240, close: true }),
    ]),
    v.buttons("zoom", { x: canvas.width - 8, y: 8, corner: "top-right" }, [
      { key: "zoom-in", label: "+" },
      { key: "zoom-out", label: "−", disabled: model.zoom <= ZOOM.min },
      { key: "reset", label: "Reset" },
      { key: "labels", label: "Labels", pressed: model.labels },
    ]),
  ];
}
