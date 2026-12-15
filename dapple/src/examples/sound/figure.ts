// Sounds chosen by meaning, and the rules of voices: a tapped bar plays a
// marimba note from `u.scaleNote`, so any order is in tune; a ball dropped from
// the sky lands with a `knock`, a different take each time; playing every bar
// once earns a `chime`. Each sound gets a new id from a counter in the model.
// A click asks for its sounds, and the next `tick` (on the click's tick)
// stamps them with `msg.tick`, as a landing is. The model takes the tick
// only when the drawing changes: while a ball falls, on a hit, and when a bar
// stops ringing; otherwise `tick` returns it unchanged. Linked from
// docs/sound-samples.md.
import type { Wake, AcceptsDecl, DeepReadonly, Drawing, Msg, RootDrawing, UpdateTools, DrawTools, Voice } from "@ianb/dapple";

export const accepts = { time: "request", pointer: ["down"] } as const satisfies AcceptsDecl;

export const size = { width: 400, height: 260 };

const BARS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const FLOOR = 230;
const GRAVITY = 0.35;
/** A sound is returned for this many ticks after it starts; by then it has finished. */
const KEEP = 240;

interface Heard {
  n: number;
  at: number;
  kind: "bar" | "knock" | "chime";
  /** The bar played, for a "bar" sound. */
  bar: number;
  note: string;
}

interface Ball {
  x: number;
  y: number;
  vy: number;
}

type Asked = Pick<Heard, "kind" | "bar" | "note">;

export interface Model {
  /** The tick now, kept while something falls and when a bar stops ringing. */
  tick: number;
  count: number;
  heard: readonly Heard[];
  /** Sounds clicks asked for; the next `tick` starts them. */
  asked: readonly Asked[];
  played: readonly number[];
  balls: readonly Ball[];
}

/** Ticks a bar shows gold after it is hit. */
const RING = 10;

export function init(_u: UpdateTools<typeof accepts>): Model {
  return { tick: 0, count: 0, heard: [], asked: [], played: [], balls: [] };
}

/** The model with one more sound under a new id, starting at tick `at`. */
function hear(model: DeepReadonly<Model>, a: { asked: Asked; at: number }): Model {
  const heard = [...model.heard.filter((h) => a.at - h.at < KEEP), { ...a.asked, n: model.count, at: a.at }];
  return { ...model, count: model.count + 1, heard };
}

function playBar(model: DeepReadonly<Model>, bar: number, u: UpdateTools<typeof accepts>): Model {
  const played = model.played.includes(bar) ? model.played : [...model.played, bar];
  const asked: Asked[] = [...model.asked, { kind: "bar", bar, note: u.scaleNote(bar) }];
  const finished = played.length === BARS.length && model.played.length < BARS.length;
  return { ...model, played, asked: finished ? [...asked, { kind: "chime", bar: -1, note: "" }] : asked };
}

function advance(model: DeepReadonly<Model>, tick: number): Model {
  const rang = model.heard.some((h) => h.kind === "bar" && tick - h.at === RING);
  if (model.balls.length === 0 && model.asked.length === 0 && !rang) return model;
  const landed = model.balls.filter((b) => b.y + b.vy >= FLOOR - 6);
  const falling = model.balls.filter((b) => b.y + b.vy < FLOOR - 6).map((b) => ({ ...b, y: b.y + b.vy, vy: b.vy + GRAVITY }));
  // Clicks on this tick ran before this tick: their sounds, then the landings, start now.
  const knocks = landed.map((): Asked => ({ kind: "knock", bar: -1, note: "" }));
  const heard = [...model.asked, ...knocks].reduce<Model>((m, asked) => hear(m, { asked, at: tick }), { ...model, asked: [], balls: falling });
  return { ...heard, tick };
}

export function wake(model: DeepReadonly<Model>): Wake {
  if (model.balls.length > 0 || model.asked.length > 0) return "next";
  const ringing = model.heard.find(h => h.kind === "bar" && h.at + RING > model.tick);
  return ringing ? { at: ringing.at + RING } : "never";
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick":
      return advance(model, msg.tick);
    case "pointer": {
      const bar = BARS.find((i) => msg.targets.includes(`bar-${i}`));
      if (bar !== undefined) {
        u.handled(`bar-${bar}`);
        return playBar(model, bar, u);
      }
      if (!msg.targets.includes("sky")) return model;
      u.handled("drop");
      return { ...model, balls: [...model.balls, { x: msg.x, y: msg.y, vy: 0 }] };
    }
  }
}

export function sound(model: DeepReadonly<Model>): readonly Voice[] {
  return model.heard.map((h): Voice => {
    const id = `${h.kind}-${h.n}`;
    switch (h.kind) {
      case "bar":
        return { id, at: h.at, kind: "note", instrument: "marimba", note: h.note, gain: 0.4 };
      case "chime":
        return { id, at: h.at, kind: "sample", name: "chime", gain: 0.4 };
      case "knock":
        return { id, at: h.at, kind: "sample", name: "knock", variant: h.n, rate: 0.9 + (h.n % 3) * 0.1, gain: 0.35 };
    }
  });
}

/** One marimba bar, shorter to the right: gold while it rings, darker once played. */
function drawBar(d: DrawTools, i: number, model: DeepReadonly<Model>): Drawing {
  const ringing = model.heard.some((h) => h.kind === "bar" && h.bar === i && model.tick - h.at < RING);
  const fill = ringing ? "#f2b84b" : model.played.includes(i) ? "#b5793a" : "#8a5a2b";
  const height = 80 - i * 6;
  return d.roundRect(30 + i * 43, FLOOR - height, 40, height, 4, { fill, name: `bar-${i}` });
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  // The words and the floor never change: a symbol records them once.
  const still = d.symbol({ key: "still" }, () => [
    d.text("Tap a bar to play it. Tap the sky to drop a ball.", { x: 200, y: 24 }, { fontSize: 13, align: "center", valign: "middle", fill: "#5a5040" }),
    d.rect(0, FLOOR, 400, 30, { fill: "#6b4a2b" }),
  ]);
  return [
    d.background("#f4efe4"),
    d.rect(0, 0, 400, FLOOR, { fill: "transparent", name: "sky" }),
    d.use(still, 0, 0),
    BARS.map((i) => drawBar(d, i, model)),
    model.balls.map((ball) => d.circle(ball.x, ball.y, 5, { fill: "#3b6ea8" })),
  ];
}
