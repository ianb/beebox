// Motion in seconds with the `/motion` helpers: a 12-second loop scheduled as
// a `series` of named spans, ducks on a timed `walk` that bob by distance
// walked (so their feet keep pace) and sway on their own `wave` phase, and a
// bell that `jiggle`s from the moment it is clicked while its "dong" pops on a
// `spring`. Linked from docs/motion.md.
import type { DeepReadonly, Drawing, Msg, RootDrawing, Util, Vec2, View } from "@ianbicking/canvas-loop";
import type { Walk } from "@ianbicking/canvas-loop/motion";
import { cycle, envelope, hop, jiggle, progress, series, spring, walk, walkAt, wave, within } from "@ianbicking/canvas-loop/motion";

export const canvas = { width: 520, height: 320 };

const LOOP = 12;
/** The loop's schedule, in seconds: typed spans, read as `SCENE.parade.end`. */
const SCENE = series(0, [
  ["dawn", 2],
  ["parade", 7],
  ["rest", { dur: 2.5, gap: 0.5 }],
]);
const GROUND = 250;
const POND: Vec2 = [300, GROUND + 2];
/** Each duck walks the same stops, setting off 0.6 s after the one before. */
const DUCKS = [0, 1, 2].map((i) =>
  walk(
    [{ at: [-40, GROUND] }, { at: [POND[0] - 40 + i * 4, GROUND], wait: 1.2 }, { at: [580, GROUND], speed: 140 }],
    { start: SCENE.parade.start + i * 0.6, speed: 90 },
  ),
);
const BELL: Vec2 = [440, 96];
const POP = { bounce: 0.5, visualDuration: 0.35 } as const;

export interface Model {
  t: number;
  /** When the bell was struck (seconds), or null. */
  struckAt: number | null;
  /** A click waiting for the next tick to stamp it with that tick's time. */
  struck: boolean;
}

export function init(): Model {
  return { t: 0, struckAt: null, struck: false };
}

export function update(model: DeepReadonly<Model>, msg: Msg, u: Util): Model {
  switch (msg.type) {
    case "tick":
      // A click arrives before its frame's tick; stamping it here starts the swing on that frame exactly.
      return { t: msg.t, struckAt: model.struck ? msg.t : model.struckAt, struck: false };
    case "pointer":
      if (msg.phase !== "down") return model;
      if (!msg.targets.includes("bell")) return model;
      u.handled("strike the bell");
      return { ...model, struck: true };
    case "param":
    case "key":
    case "wheel":
    case "pinch":
    case "html":
    case "trigger":
      return model;
  }
}

function duck(v: View, d: { w: Walk; i: number; lt: number }): Drawing {
  const { w, i, lt } = d;
  const at = walkAt(w, lt);
  // A hop per 18 px walked: slow ducks waddle slowly, standing ducks don't.
  const bob = at.moving ? hop(at.distance / 18, 1) * 5 : 0;
  const sway = wave(lt, 1.4, { lo: -0.08, hi: 0.08, phase: i / 3 });
  const [x, y] = at.p;
  return v.at({ translate: [x, y - bob], rotate: at.moving ? sway : sway / 3 }, [
    v.ellipse(0, -12, 16, 10, { fill: "#f3e9c6" }),
    v.circle(12, -24, 7, { fill: "#f3e9c6" }),
    v.triangle(18, -25, 25, -23, 18, -21, { fill: "#e49a3a" }),
    v.circle(14, -26, 1.4, { fill: "#2a2b40" }),
  ]);
}

function bell(v: View, model: DeepReadonly<Model>): Drawing {
  const since = model.struckAt === null ? -1 : model.t - model.struckAt;
  // Swing from rest, a period of 0.9 s, halving every 0.6 s.
  const angle = 0.5 * jiggle(since, 0.9, 0.6);
  const ringing = since >= 0 && since < 2.5;
  return [
    v.rect(BELL[0] - 3, BELL[1] - 20, 6, GROUND - BELL[1] + 20, { fill: "#1d1b22" }),
    v.rect(BELL[0] - 30, BELL[1] - 24, 60, 6, { fill: "#1d1b22" }),
    v.at({ name: "bell", translate: BELL, rotate: angle }, [
      v.rect(-26, -4, 52, 56, { fill: "transparent" }),
      v.path([["move", -16, 34], ["quad", -16, 0, 0, 0], ["quad", 16, 0, 16, 34], ["close"]], { fill: "#d4a640" }),
      v.circle(0, 38, 4, { fill: "#8a6a20" }),
    ]),
    ringing && v.at({ translate: [BELL[0] + 40, BELL[1] - 2], scale: spring(since, POP) }, v.text("dong", { x: 0, y: 0 }, { size: 14, align: "center", valign: "middle", fill: "#f3e9c6", style: "italic" })),
  ];
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const lt = cycle(model.t, LOOP).t;
  const sun = progress(lt, SCENE.dawn, "out-sine");
  const title = envelope(lt, SCENE.parade, { in: 0.6, out: 0.6 });
  return [
    v.background(v.linearGradient(0, 0, 0, GROUND, [[0, sun > 0.5 ? "#6d8fc4" : "#2b3355"], [1, "#e7b98a"]])),
    v.circle(90, GROUND - 160 * sun, 26, { fill: "#ffd27a" }),
    v.rect(0, GROUND, 520, 70, { fill: "#55704a" }),
    v.ellipse(POND[0], POND[1] + 14, 70, 10, { fill: "#4f7fa8" }),
    DUCKS.map((w, i) => duck(v, { w, i, lt })),
    bell(v, model),
    title > 0 && v.group({ opacity: title }, v.text("The morning parade", { x: 16, y: 16 }, { size: 16, fill: "#1d1b22", style: "bold" })),
    within(lt, SCENE.rest) && v.text("…and rest.", { x: 16, y: 40 }, { size: 13, fill: "#1d1b22" }),
    v.text("Click the bell.", { x: 400, y: 290 }, { size: 12, fill: "#e8efe0" }),
  ];
}
