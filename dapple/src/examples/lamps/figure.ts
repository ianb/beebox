// Timing an animation from a click: a click on a lamp marks it, and the next `tick`
// records the tick it was lit, per lamp. Everything after is a pure function
// of `tick - litAt[id]` through `d.tween` (the bulb catches, dips, then warms
// up; the pool of light on the path spreads), so `update` keeps no animation
// state: it keeps the tick only while a lamp is warming, then returns the
// same model. Linked from docs/draw-basics.md (`tween`) and
// docs/draw-symbols.md.
import type { Wake, AcceptsDecl, DeepReadonly, Drawing, Msg, RootDrawing, UpdateTools, Vec2, DrawTools } from "@ianb/dapple";

export const accepts = { time: "request", pointer: ["down"] } as const satisfies AcceptsDecl;

export const size = { width: 520, height: 320 };

const IDS = ["a", "b", "c"] as const;
type Id = (typeof IDS)[number];
const X: Record<Id, number> = { a: 110, b: 260, c: 410 };
const GROUND = 250;
const GLASS = (x: number): Vec2[] => [[x - 14, 88], [x + 14, 88], [x + 10, 118], [x - 10, 118]];

/** The tick each lamp was lit on; "clicked" until the next `tick` stamps it; null while it is dark. */
type Lit = number | "clicked" | null;

export interface Model {
  /** The tick now, kept while a lamp warms. */
  tick: number;
  litAt: Record<Id, Lit>;
}

/** Ticks a lamp takes to warm fully: the longest of its tweens. */
const WARM = 60;

export function init(u: UpdateTools<typeof accepts>): Model {
  return { tick: 0, litAt: u.record(IDS, (): Lit => null) };
}

export function wake(model: DeepReadonly<Model>): Wake {
  return IDS.some(id => {
    const at = model.litAt[id];
    return at === "clicked" || (typeof at === "number" && model.tick - at < WARM);
  }) ? "next" : "never";
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick": {
      // Events for tick N run before its tick, so a lamp clicked on tick N starts on tick N.
      const litAt = u.record(IDS, (id) => (model.litAt[id] === "clicked" ? msg.tick : model.litAt[id]));
      const warming = IDS.some((id) => {
        const at = litAt[id];
        return typeof at === "number" && msg.tick - at <= WARM;
      });
      return warming ? { tick: msg.tick, litAt } : model;
    }
    case "pointer": {
      const id = IDS.find((i) => msg.targets.includes(`lamp-${i}`));
      if (id === undefined || model.litAt[id] !== null) return model;
      u.handled(`light ${id}`);
      return { ...model, litAt: { ...model.litAt, [id]: "clicked" } };
    }
  }
}

function lamp(d: DrawTools, id: Id, since: number | null): Drawing {
  const x = X[id];
  const t = since ?? -1;
  // The bulb catches, dips, and warms to full over a second.
  const glow = d.tween([[0, 0], [4, 0.7], [9, 0.25], [50, 1]], t, "out");
  const pool = d.tween([[0, 0], [60, 1]], t, "in-out");
  return [
    d.group({ opacity: pool, blend: "screen", isolate: true }, d.ellipse(x, GROUND + 8, 90, 22, { fill: d.radialGradient(x, GROUND + 8, 90, 22, [[0, "rgba(255,200,120,0.8)"], [1, "rgba(255,196,110,0)"]]) })),
    d.rect(x - 3, 118, 6, GROUND - 118, { fill: "#1d1b22" }),
    d.group({ name: `lamp-${id}` }, [
      // A larger transparent box under the name gives a fingertip room.
      d.rect(x - 24, 74, 48, 60, { fill: "transparent" }),
      d.polygon(GLASS(x), { fill: "#3b3a44" }),
      glow > 0 && d.group({ opacity: glow, effects: { glow: { blur: 16, color: "#ffb04a", strength: 3 } }, isolate: true }, d.polygon(GLASS(x), { fill: "#ffd98a" })),
      d.polygon([[x - 18, 88], [x, 76], [x + 18, 88]], { fill: "#1d1b22" }),
    ]),
  ];
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  return [
    d.background(d.linearGradient(0, 0, 0, GROUND, [[0, "#1b2240"], [0.7, "#4b4a72"], [1, "#9a7a8a"]])),
    d.polygon([[0, 200], [90, 170], [180, 188], [300, 160], [420, 184], [520, 168], [520, GROUND], [0, GROUND]], { fill: "#2a2b40" }),
    d.rect(0, GROUND, 520, 70, { fill: "#3a3542" }),
    IDS.map((id) => {
      const at = model.litAt[id];
      return lamp(d, id, typeof at === "number" ? model.tick - at : null);
    }),
    d.text("Click a lamp to light it.", { x: 16, y: 16 }, { fontSize: 13, fill: "#c9c3d8" }),
  ];
}
