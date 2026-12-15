// Motion in seconds with the `/motion` helpers: a 12-second loop scheduled as
// a `series` of named spans, ducks on a timed `walk` that bob by distance
// walked (so their feet keep pace) and sway on their own `wave` phase, and a
// bell that `jiggle`s from the moment it is clicked while its "dong" pops on a
// `spring`. Linked from docs/motion.md.
import type { AcceptsDecl, DeepReadonly, Drawing, Msg, RootDrawing, UpdateTools, Vec2, DrawTools } from "@ianb/dapple";
import type { Walk } from "@ianb/dapple/motion";
import { cycle, envelope, hop, jiggle, progress, series, spring, walk, walkAt, wave, within } from "@ianb/dapple/motion";

export const accepts = { time: "always", pointer: ["down"] } as const satisfies AcceptsDecl;

export const size = { width: 520, height: 320 };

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

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick":
      // A click arrives before its tick; stamping it here starts the swing on that tick exactly.
      return { t: msg.t, struckAt: model.struck ? msg.t : model.struckAt, struck: false };
    case "pointer":
      if (!msg.targets.includes("bell")) return model;
      u.handled("strike the bell");
      return { ...model, struck: true };
  }
}

function duck(d: DrawTools, pose: { w: Walk; i: number; lt: number }): Drawing {
  const { w, i, lt } = pose;
  const at = walkAt(w, lt);
  // A hop per 18 px walked: slow ducks waddle slowly, standing ducks don't.
  const bob = at.moving ? hop(at.distance / 18, 1) * 5 : 0;
  const sway = wave(lt, 1.4, { lo: -0.08, hi: 0.08, phase: i / 3 });
  const [x, y] = at.p;
  return d.group({ translate: [x, y - bob], rotate: (at.moving ? sway : sway / 3) * (180 / Math.PI) }, [
    d.ellipse(0, -12, 16, 10, { fill: "#f3e9c6" }),
    d.circle(12, -24, 7, { fill: "#f3e9c6" }),
    d.polygon([[18, -25], [25, -23], [18, -21]], { fill: "#e49a3a" }),
    d.circle(14, -26, 1.4, { fill: "#2a2b40" }),
  ]);
}

function bell(d: DrawTools, model: DeepReadonly<Model>): Drawing {
  const since = model.struckAt === null ? -1 : model.t - model.struckAt;
  // Swing from rest, a period of 0.9 s, halving every 0.6 s.
  const angle = (90 / Math.PI) * jiggle(since, 0.9, 0.6);
  const ringing = since >= 0 && since < 2.5;
  return [
    d.rect(BELL[0] - 3, BELL[1] - 20, 6, GROUND - BELL[1] + 20, { fill: "#1d1b22" }),
    d.rect(BELL[0] - 30, BELL[1] - 24, 60, 6, { fill: "#1d1b22" }),
    d.group({ name: "bell", translate: BELL, rotate: angle }, [
      d.rect(-26, -4, 52, 56, { fill: "transparent" }),
      d.path("M-16 34 Q-16 0 0 0 Q16 0 16 34 Z", { fill: "#d4a640" }),
      d.circle(0, 38, 4, { fill: "#8a6a20" }),
    ]),
    ringing && d.group({ translate: [BELL[0] + 40, BELL[1] - 2], scale: spring(since, POP) }, d.text("dong", { x: 0, y: 0 }, { fontSize: 14, align: "center", valign: "middle", fill: "#f3e9c6", fontStyle: "italic" })),
  ];
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  const lt = cycle(model.t, LOOP).t;
  const sun = progress(lt, SCENE.dawn, "out-sine");
  const title = envelope(lt, SCENE.parade, { in: 0.6, out: 0.6 });
  return [
    d.background(d.linearGradient(0, 0, 0, GROUND, [[0, sun > 0.5 ? "#6d8fc4" : "#2b3355"], [1, "#e7b98a"]])),
    d.circle(90, GROUND - 160 * sun, 26, { fill: "#ffd27a" }),
    d.rect(0, GROUND, 520, 70, { fill: "#55704a" }),
    d.ellipse(POND[0], POND[1] + 14, 70, 10, { fill: "#4f7fa8" }),
    DUCKS.map((w, i) => duck(d, { w, i, lt })),
    bell(d, model),
    title > 0 && d.group({ opacity: title, isolate: true }, d.text("The morning parade", { x: 16, y: 16 }, { fontSize: 16, fill: "#1d1b22", fontWeight: "bold" })),
    within(lt, SCENE.rest) && d.text("…and rest.", { x: 16, y: 40 }, { fontSize: 13, fill: "#1d1b22" }),
    d.text("Click the bell.", { x: 400, y: 290 }, { fontSize: 12, fill: "#e8efe0" }),
  ];
}
