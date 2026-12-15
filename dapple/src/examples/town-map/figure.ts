// HTML over a moving map (docs/html-layer.md). Drag, scroll or pinch the
// town and click a landmark to open its Markdown card.
//
//   - the streets and buildings share one symbol under the camera.
//   - names, landmarks and their hit shapes follow the camera too.
//     Each is drawn at a world point inside the camera and scaled by
//     `1 / zoom`, so it keeps its size on screen while the map zooms.
//   - a click on a landmark (named by its id; a press that did not move)
//     opens its card: `d.popup` inside the camera's `d.group`, so the card
//     follows a pan and hides when its landmark leaves the view. Its Markdown
//     holds an https link and a `#msg:` link to the next landmark;
//     `{ type: "html", event: "link", msg }` moves the camera there and opens
//     that card, and `event: "close"` closes it.
//   - `d.buttons` puts "+", "−", "Reset" and a "Labels" toggle in the top
//     right corner; each press is `{ type: "html", event: "press", key }`.
//
// The inputs file drags and scrolls the map, pinches in on the market, opens
// its card, follows its links to the boathouse and the mill, closes the card,
// and zooms out two steps.
import type { AcceptsDecl, DeepReadonly, HtmlMsg, Msg, PointerMsg, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";
import { rng } from "@ianb/dapple/random";

export const accepts = {
  pointer: ["drag"],
  html: ["press", "link", "close"],
  wheel: true,
  pinch: true,
  hint: "Drag or scroll to move, pinch to zoom",
} as const satisfies AcceptsDecl;

export const size = { width: 480, height: 320 };


/** The town's size in world units: one unit is a meter. */
const WORLD = { w: 1600, h: 1100 } as const;
/** Quarter-octave steps match the renderer's scale ladder. */
const STEPS = { min: -7, max: 5 } as const;
const zoomOf = (m: DeepReadonly<Model>): number => 2 ** (Math.round(m.steps) / 4);
/** A press that moves farther than this, in canvas pixels, is a drag, not a click. */
const CLICK_SLOP = 4;

// ── The town ─────────────────────────────────────────────────────────

/** The river's center line: it enters on the west at y ≈ 660 and leaves on the east at y ≈ 600. */
const riverY = (x: number): number => 700 + 120 * Math.sin((x - 150) / 330);
const RIVER_HALF = 40;
const RIVER_LINE: readonly (readonly [number, number])[] = Array.from({ length: 44 }, (_, i) => [i * 40 - 40, riverY(i * 40 - 40)] as const);
const bank = (dy: number): [number, number][] => RIVER_LINE.map(([x, y]) => [x, y + dy]);

interface Street {
  readonly name: string;
  readonly axis: "h" | "v";
  /** y of a horizontal street, x of a vertical one. */
  readonly at: number;
  readonly w: number;
  /** Where along the street its name is written. */
  readonly labels: readonly number[];
}

const STREETS: readonly Street[] = [
  { name: "North Row", axis: "h", at: 170, w: 14, labels: [450, 1180] },
  { name: "High Street", axis: "h", at: 430, w: 22, labels: [130, 1180] },
  { name: "Water Lane", axis: "h", at: 960, w: 14, labels: [450, 1180] },
  { name: "Orchard Lane", axis: "v", at: 260, w: 14, labels: [300, 880] },
  { name: "Church Street", axis: "v", at: 640, w: 16, labels: [300, 560] },
  { name: "Mill Road", axis: "v", at: 1000, w: 18, labels: [290, 880] },
  { name: "Quarry Road", axis: "v", at: 1360, w: 14, labels: [300, 820] },
];

const PARK = { x: 276, y: 186, w: 352, h: 232 } as const;
const POND = { x: 1185, y: 300, rx: 125, ry: 80 } as const;
const PLAZA = { x: 380, y: 448, w: 170, h: 110 } as const;

interface Lot {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Buildings drawn by hand; the generated houses keep clear of them. */
const SPECIAL: Readonly<Record<"townhall" | "library" | "mill" | "station" | "boathouse", Lot & { fill: string }>> = {
  townhall: { x: 760, y: 350, w: 124, h: 64, fill: "#e6c9a2" },
  library: { x: 712, y: 186, w: 96, h: 62, fill: "#d9cbe6" },
  mill: { x: 1014, y: 360, w: 58, h: 54, fill: "#dcc3a3" },
  station: { x: 1410, y: 446, w: 160, h: 46, fill: "#cfd2d6" },
  boathouse: { x: 806, y: riverY(830) - RIVER_HALF - 36, w: 50, h: 30, fill: "#d8b993" },
};

const overlaps = (a: Lot, b: Lot): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const CLEAR: readonly Lot[] = [PARK, PLAZA, { x: POND.x - POND.rx - 10, y: POND.y - POND.ry - 10, w: POND.rx * 2 + 20, h: POND.ry * 2 + 20 }, ...Object.values(SPECIAL).map((s) => ({ x: s.x - 8, y: s.y - 8, w: s.w + 16, h: s.h + 16 }))];
/** A lot clear of the river and its green banks. */
const offRiver = (l: Lot): boolean => [l.x, l.x + l.w / 2, l.x + l.w].every((x) => l.y > riverY(x) + RIVER_HALF + 34 || l.y + l.h < riverY(x) - RIVER_HALF - 34);

/** Houses in rows along each block's edges, placed once from a seeded generator. */
const HOUSES: readonly (Lot & { fill: string })[] = (() => {
  const random = rng(11);
  const xs = [0, ...STREETS.filter((s) => s.axis === "v").map((s) => s.at), WORLD.w];
  const ys = [0, ...STREETS.filter((s) => s.axis === "h").map((s) => s.at), WORLD.h];
  const fills = ["#eadcc6", "#e2cfb2", "#ead6c9", "#dcd3c0"];
  const out: (Lot & { fill: string })[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < ys.length; j++) {
      const [x0, x1, y0, y1] = [(xs[i] ?? 0) + 16, (xs[i + 1] ?? 0) - 16, (ys[j] ?? 0) + 16, (ys[j + 1] ?? 0) - 16];
      const rows = y1 - y0 > 200 ? [y0, y0 + 46, y1 - 40, y1 - 86] : [y0, y1 - 36];
      for (const row of rows) {
        for (let x = x0 + random() * 6; x < x1 - 20; ) {
          const lot = { x, y: row, w: Math.min(22 + random() * 22, x1 - x), h: 26 + random() * 10, fill: fills[Math.floor(random() * fills.length)] ?? "#eadcc6" };
          if (offRiver(lot) && !CLEAR.some((c) => overlaps(lot, c))) out.push(lot);
          x += lot.w + 4 + random() * 6;
        }
      }
    }
  }
  return out;
})();

/** Trees in the park and along the river's green banks. */
const TREES: readonly (readonly [number, number, number])[] = (() => {
  const random = rng(5);
  const park = Array.from({ length: 46 }, (): readonly [number, number, number] => [PARK.x + 14 + random() * (PARK.w - 28), PARK.y + 14 + random() * (PARK.h - 28), 7 + random() * 5]);
  const banks = Array.from({ length: 70 }, (_, i): readonly [number, number, number] => {
    const x = i * 23 + random() * 10;
    return [x, riverY(x) + (i % 2 === 0 ? -1 : 1) * (RIVER_HALF + 14 + random() * 12), 5 + random() * 4];
  });
  return [...park, ...banks].filter(([x, y]) => STREETS.every((s) => Math.abs((s.axis === "h" ? y : x) - s.at) > s.w / 2 + 10));
})();

const INK = { brush: "ink", gesture: { pressure: "even", wobble: 0.6 } } as const;

function town(d: DrawTools): RootDrawing {
  const h = STREETS.filter((s) => s.axis === "h");
  const vert = STREETS.filter((s) => s.axis === "v");
  const streetLine = (s: Street, style: { stroke: string; strokeWidth: number }): RootDrawing =>
    s.axis === "h" ? d.line(-10, s.at, WORLD.w + 10, s.at, style) : d.line(s.at, -10, s.at, WORLD.h + 10, style);
  return [
    d.rect(0, 0, WORLD.w, WORLD.h, { fill: "#f4efe3" }),
    d.curve(RIVER_LINE, false, { stroke: "#d5e6bf", strokeWidth: RIVER_HALF * 2 + 70 }),
    d.rect(PARK.x, PARK.y, PARK.w, PARK.h, { fill: "#cfe4b1" }),
    d.rect(PARK.x, PARK.y, PARK.w, PARK.h, { stroke: "#7fa35f", strokeWidth: 2, brush: "pencil" }),
    d.curve([[PARK.x, PARK.y + 60], [PARK.x + 120, PARK.y + 110], [PARK.x + 240, PARK.y + 90], [PARK.x + PARK.w, PARK.y + 170]], false, { stroke: "#f3ead2", strokeWidth: 5 }),
    d.curve([[PARK.x + 170, PARK.y], [PARK.x + 150, PARK.y + 120], [PARK.x + 200, PARK.y + PARK.h]], false, { stroke: "#f3ead2", strokeWidth: 5 }),
    d.curve(RIVER_LINE, false, { stroke: "#a3cde4", strokeWidth: RIVER_HALF * 2 }),
    d.curve(bank(-RIVER_HALF), false, { stroke: "#4f86ad", strokeWidth: 2.2, ...INK }),
    d.curve(bank(RIVER_HALF), false, { stroke: "#4f86ad", strokeWidth: 2.2, ...INK }),
    d.ellipse(POND.x, POND.y, POND.rx, POND.ry, { fill: "#a3cde4" }),
    d.ellipse(POND.x, POND.y, POND.rx, POND.ry, { stroke: "#4f86ad", strokeWidth: 2.2, ...INK }),
    TREES.map(([x, y, r]) => d.circle(x, y, r, { fill: "#9fc584", stroke: "#6f9a55", strokeWidth: 1.2 })),
    d.rect(PLAZA.x, PLAZA.y, PLAZA.w, PLAZA.h, { fill: "#eadfca", stroke: "#c9b89a", strokeWidth: 1.5 }),
    HOUSES.map((l) => d.rect(l.x, l.y, l.w, l.h, { fill: l.fill, stroke: "#bca98c", strokeWidth: 1 })),
    Object.values(SPECIAL).map((l) => d.rect(l.x, l.y, l.w, l.h, { fill: l.fill, stroke: "#7d6446", strokeWidth: 1.6 })),
    d.line(SPECIAL.boathouse.x + 20, SPECIAL.boathouse.y + 30, SPECIAL.boathouse.x + 20, riverY(830) - 10, { stroke: "#8a6a44", strokeWidth: 6 }),
    [...h, ...vert].map((s) => streetLine(s, { stroke: "#d6c9b1", strokeWidth: s.w + 5 })),
    [...h, ...vert].map((s) => streetLine(s, { stroke: "#fffaf0", strokeWidth: s.w })),
    // Bridges: parapets where each north–south street crosses the river.
    vert.flatMap((s) => {
      const y = riverY(s.at);
      return [-1, 1].map((side) => d.line(s.at + side * (s.w / 2 + 3), y - RIVER_HALF - 10, s.at + side * (s.w / 2 + 3), y + RIVER_HALF + 10, { stroke: "#7d6e58", strokeWidth: 3 }));
    }),
  ];
}

// ── Landmarks and their cards ────────────────────────────────────────

type PlaceId = "townhall" | "library" | "market" | "boathouse" | "mill" | "station";

interface Place {
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly label: string;
  readonly card: string;
}

const PLACES: Readonly<Record<PlaceId, Place>> = {
  townhall: {
    x: 822, y: 382, color: "#b45309", label: "Town Hall",
    card: "### Town Hall\nThe council meets on the **first Tuesday** of each month.\n\n- licenses and permits\n- [x] step-free entrance\n\n[Agendas](https://example.org/agendas) · up the road: the [library](#msg:library)",
  },
  library: {
    x: 760, y: 217, color: "#7c3aed", label: "Library",
    card: "### Library\nOpen **9–5**, closed Mondays. Story time on Saturdays.\n\nDown Church Street: the [market](#msg:market)",
  },
  market: {
    x: 465, y: 503, color: "#dc2626", label: "Market Square",
    card: "### Market Square\nStalls on **Saturdays**, 8 to 1.\n\n| Stall | Sells |\n|:-|:-|\n| Hobbs | apples |\n| Okafor | bread |\n\nDown by the river: the [boathouse](#msg:boathouse)",
  },
  boathouse: {
    x: 831, y: SPECIAL.boathouse.y + 15, color: "#0369a1", label: "Boathouse",
    card: "### Boathouse\nRowboats by the hour from May.\n\n> A life jacket for every rower.\n\nUp Mill Road: the [old mill](#msg:mill)",
  },
  mill: {
    x: 1043, y: 387, color: "#92400e", label: "Old Mill",
    card: "### Old Mill\nGround flour from 1790 to 1952; now a café on Mill Pond.\n\nEast along High Street: the [station](#msg:station)",
  },
  station: {
    x: 1490, y: 469, color: "#334155", label: "Station",
    card: "### Station\nTrains to the city at `:15` and `:45`.\n\nBack to the [town hall](#msg:townhall)",
  },
};

const IDS: readonly PlaceId[] = ["townhall", "library", "market", "boathouse", "mill", "station"];
const isPlace = (name: string | undefined): name is PlaceId => name !== undefined && Object.hasOwn(PLACES, name);

// ── Model and update ─────────────────────────────────────────────────

export interface Model {
  /** The world point at the canvas's top left. */
  x: number;
  y: number;
  /** The zoom in quarter octaves, not rounded, so small pinches add up; `zoomOf` rounds it (canvas pixels per meter). */
  steps: number;
  open: PlaceId | undefined;
  labels: boolean;
  /** A press that has not been released: where the pointer was last, how far it has moved in all, and the landmark it began on. */
  drag: { x: number; y: number; moved: number; on: PlaceId | undefined } | undefined;
}

/** The camera kept so the canvas never shows past the map's edges (centered when the map is smaller than the view). */
function clamp(m: Model): Model {
  const zoom = zoomOf(m);
  const fit = (at: number, view: number, extent: number): number => (view >= extent ? (extent - view) / 2 : Math.min(Math.max(at, 0), extent - view));
  return { ...m, x: fit(m.x, size.width / zoom, WORLD.w), y: fit(m.y, size.height / zoom, WORLD.h) };
}

/** The camera at `steps` with world point (`wx`, `wy`) under canvas point (`cx`, `cy`). */
function zoomAbout(m: Model, a: { steps: number; wx: number; wy: number; cx: number; cy: number }): Model {
  const steps = Math.min(STEPS.max, Math.max(STEPS.min, a.steps));
  const zoom = zoomOf({ ...m, steps });
  return clamp({ ...m, steps, x: a.wx - a.cx / zoom, y: a.wy - a.cy / zoom });
}

/** Zoom by `k` quarter octaves about canvas point (`cx`, `cy`). */
function zoomBy(m: Model, a: { k: number; cx: number; cy: number }): Model {
  const zoom = zoomOf(m);
  return zoomAbout(m, { steps: m.steps + a.k, wx: m.x + a.cx / zoom, wy: m.y + a.cy / zoom, cx: a.cx, cy: a.cy });
}

const CENTER = { cx: size.width / 2, cy: size.height / 2 } as const;

/** The camera with `id` a little below the canvas's center, leaving room for its card above. */
const lookAt = (m: Model, id: PlaceId): Model => zoomAbout(m, { steps: m.steps, wx: PLACES[id].x, wy: PLACES[id].y, cx: size.width / 2, cy: size.height * 0.7 });

export function init(): Model {
  return clamp({ x: 290, y: 235, steps: -3, open: undefined, labels: true, drag: undefined });
}

function onHtml(model: Model, msg: HtmlMsg, u: UpdateTools<typeof accepts>): Model {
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
      if (msg.key === "zoom-in") return zoomBy({ ...model, steps: Math.round(model.steps) }, { k: 2, ...CENTER });
      if (msg.key === "zoom-out") return zoomBy({ ...model, steps: Math.round(model.steps) }, { k: -2, ...CENTER });
      if (msg.key === "labels") return { ...model, labels: !model.labels };
      return msg.key === "reset" ? init() : model;
  }
}

/**
 * A press starts a drag; each move pans by the pointer's movement. A press
 * released without moving is a click: on a landmark it opens the card, on
 * the map it closes an open one. A release the browser took is not a click.
 */
function onPointer(model: DeepReadonly<Model>, msg: PointerMsg, u: UpdateTools<typeof accepts>): Model {
  switch (msg.phase) {
    case "down": {
      const on = msg.targets.find(isPlace);
      u.handled(on === undefined ? "grab" : `press-${on}`);
      return { ...model, drag: { x: msg.x, y: msg.y, moved: 0, on } };
    }
    case "move": {
      const { drag } = model;
      if (drag === undefined) return model;
      const dx = msg.x - drag.x, dy = msg.y - drag.y;
      const zoom = zoomOf(model);
      u.handled("drag");
      return clamp({ ...model, x: model.x - dx / zoom, y: model.y - dy / zoom, drag: { ...drag, x: msg.x, y: msg.y, moved: drag.moved + Math.hypot(dx, dy) } });
    }
    case "up": {
      const { drag } = model;
      if (drag === undefined) return model;
      const released = { ...model, drag: undefined };
      if (drag.moved > CLICK_SLOP || msg.cancelled === true) {
        u.handled("release");
        return released;
      }
      const on = msg.targets.find(isPlace);
      if (on !== undefined && on === drag.on) {
        u.handled(`open-${on}`);
        return { ...released, open: on };
      }
      u.handled(model.open === undefined ? "release" : "close-card");
      return { ...released, open: undefined };
    }
    case "leave":
      return model.drag === undefined ? model : { ...model, drag: undefined };
  }
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "html":
      return onHtml(model, msg, u);
    case "pointer":
      return onPointer(model, msg, u);
    case "wheel":
      u.handled("pan");
      return clamp({ ...model, x: model.x + msg.dx / zoomOf(model), y: model.y + msg.dy / zoomOf(model) });
    case "pinch":
      u.handled("zoom");
      return zoomBy(model, { k: 4 * Math.log2(msg.scale), cx: msg.x, cy: msg.y });
  }
}

// ── Drawing ──────────────────────────────────────────────────────────

/** `drawing` at world point (`x`, `y`), kept at its canvas size while the map zooms. */
const pin = (d: DrawTools, model: DeepReadonly<Model>, at: { x: number; y: number }, drawing: RootDrawing): RootDrawing => d.group({ translate: [at.x, at.y], scale: 1 / zoomOf(model) }, drawing);

const NAME = { fontSize: 11, fill: "#5b5246", halo: "#fffaf0", fontFamily: "Georgia, serif", fontStyle: "italic" } as const;

function streetNames(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  return STREETS.flatMap((s) =>
    s.labels.map((along) => {
      const at = s.axis === "h" ? { x: along, y: s.at } : { x: s.at, y: along };
      return pin(d, model, at, d.group({ rotate: s.axis === "h" ? 0 : -90 }, d.text(s.name, { x: 0, y: 0 }, { ...NAME, align: "center", valign: "middle" })));
    }),
  );
}

function areaNames(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  const area = { fontSize: 14, fontFamily: "Georgia, serif", fontStyle: "italic", align: "center", valign: "middle" } as const;
  const rx = 450;
  const slope = Math.atan((riverY(rx + 1) - riverY(rx - 1)) / 2);
  return [
    pin(d, model, { x: PARK.x + PARK.w / 2, y: PARK.y + PARK.h / 2 + 20 }, d.text("The Commons", { x: 0, y: 0 }, { ...area, fill: "#3f6b2a", halo: "#cfe4b1" })),
    pin(d, model, { x: POND.x + 20, y: POND.y + 10 }, d.text("Mill Pond", { x: 0, y: 0 }, { ...area, fill: "#1f5a85" })),
    pin(d, model, { x: rx, y: riverY(rx) }, d.group({ rotate: slope * (180 / Math.PI) }, d.text("River Alder", { x: 0, y: 0 }, { ...area, fill: "#1f5a85" }))),
  ];
}

function landmark(d: DrawTools, model: DeepReadonly<Model>, id: PlaceId): RootDrawing {
  const p = PLACES[id];
  const open = model.open === id;
  return pin(d, model, p, [
    d.circle(0, 0, open ? 10 : 8, { fill: p.color, stroke: "#ffffff", strokeWidth: 2.5, name: id, hitPad: 8 }),
    model.labels && d.text(p.label, { x: 0, y: 12 }, { fontSize: 12, fontWeight: "bold", fill: "#2b2620", halo: "#fffaf0", align: "center", name: id }),
  ]);
}

/** A bar of a round length up to 120 canvas pixels long, bottom right; it floats over the map, so its text skips the overlap check. */
function scaleBar(d: DrawTools, zoom: number): RootDrawing {
  const meters = [20, 50, 100, 200, 500].findLast((m) => m * zoom <= 120) ?? 20;
  const w = meters * zoom;
  const [x1, y] = [size.width - 12, size.height - 14];
  const ink = { stroke: "#4b4236", strokeWidth: 1.5 } as const;
  return [
    d.roundRect(x1 - w - 8, y - 20, w + 16, 26, 4, { fill: "#fffaf0d9" }),
    d.line(x1 - w, y, x1, y, ink),
    d.line(x1 - w, y - 4, x1 - w, y, ink),
    d.line(x1, y - 4, x1, y, ink),
    d.text(`${meters} m`, { x: x1 - w / 2, y: y - 4 }, { fontSize: 11, fill: "#4b4236", align: "center", valign: "bottom", overlay: true }),
  ];
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  d.cursor(model.drag === undefined ? "grab" : "grabbing");
  const z = zoomOf(model);
  const camera = { translate: [-model.x * z, -model.y * z], scale: z } as const;
  const open = model.open === undefined ? undefined : PLACES[model.open];
  const map = d.symbol({ key: "town", width: WORLD.w, height: WORLD.h }, () =>
    d.clip([[0, 0], [WORLD.w, 0], [WORLD.w, WORLD.h], [0, WORLD.h]], town(d)),
  );
  return [
    d.background("#f4efe3"),
    d.group(camera, [
      d.use(map, 0, 0),
      model.labels && z >= 0.4 && areaNames(d, model),
      model.labels && z >= 0.5 && streetNames(d, model),
      IDS.map((id) => landmark(d, model, id)),
      model.open !== undefined && open !== undefined && d.popup(`card-${model.open}`, { x: open.x, y: open.y - 10 / z }, open.card, { side: "top", maxWidth: 240, close: true }),
    ]),
    scaleBar(d, z),
    d.buttons("zoom", { x: size.width - 8, y: 8, corner: "top-right" }, [
      { key: "zoom-in", label: "+", disabled: Math.round(model.steps) >= STEPS.max },
      { key: "zoom-out", label: "−", disabled: Math.round(model.steps) <= STEPS.min },
      { key: "reset", label: "Reset" },
      { key: "labels", label: "Labels", pressed: model.labels },
    ]),
  ];
}
