// Physics stepped in `update`: each tick advances the swing by a fixed 1/60 s
// (the checker runs at 60 ticks per second), split into substeps so the integration stays stable.
// The length slider sits on the canvas (`d.control`); a new length restarts
// the swing from the release angle. Because every run gives the same ticks,
// a snapshot 60·T ticks after a release, with T the small-angle period
// 2π√(L/g), checks the swing: the bob is back within a hair of where it
// started. Linked from docs/contract.md.
import type { AcceptsDecl, DeepReadonly, Msg, ParamValues, ParamsDecl, RootDrawing, TextOptions, UpdateTools, DrawTools } from "@ianb/dapple";

const params = {
  length: { notify: true, type: "number", min: 0.3, max: 1.6, step: 0.05, default: 1.2, label: "Length (m)" },
} as const satisfies ParamsDecl;

export const accepts = { time: "always", params } as const satisfies AcceptsDecl;

export const size = { width: 480, height: 400 };

const G = 9.81;
const DT = 1 / 60;
const SUBSTEPS = 20;
const RELEASE = 0.3;
const PX_PER_M = 180;
const PIVOT = { x: 240, y: 60 } as const;
const INK = "#2b2a33";
const LABEL: TextOptions = { fontSize: 14, fill: INK };

export interface Model {
  /** Angle from straight down, radians, and its rate. */
  theta: number;
  omega: number;
}

export function init(_u: UpdateTools<typeof accepts>): Model {
  return { theta: RELEASE, omega: 0 };
}

/** One tick: 1/60 s of θ'' = −(g/L)·sin θ, by semi-implicit Euler in substeps. */
function swing(model: DeepReadonly<Model>, length: number): Model {
  let { theta, omega } = model;
  const h = DT / SUBSTEPS;
  for (let i = 0; i < SUBSTEPS; i += 1) {
    omega -= (G / length) * Math.sin(theta) * h;
    theta += omega * h;
  }
  return { theta, omega };
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick":
      return swing(model, u.params.length);
    case "param":
      return init(u);
  }
}

export function draw(d: DrawTools, model: DeepReadonly<Model>, p: ParamValues<typeof params>): RootDrawing {
  const r = p.length * PX_PER_M;
  const bob = { x: PIVOT.x + r * Math.sin(model.theta), y: PIVOT.y + r * Math.cos(model.theta) };
  const period = 2 * Math.PI * Math.sqrt(p.length / G);
  d.control("length", { x: 300, y: 352, w: 160 });
  return [
    d.background("#f1ece2"),
    // The swing's range, and the line straight down.
    d.arc(PIVOT.x, PIVOT.y, r, (Math.PI / 2 - RELEASE) * (180 / Math.PI), (Math.PI / 2 + RELEASE) * (180 / Math.PI), { stroke: "#c9bfae", strokeWidth: 1.5, strokeDasharray: [4, 5] }),
    d.line(PIVOT.x, PIVOT.y, PIVOT.x, PIVOT.y + r + 26, { stroke: "#d8cfbf", strokeWidth: 1 }),
    d.rect(PIVOT.x - 70, PIVOT.y - 14, 140, 14, { fill: "#6b5b4b" }),
    d.line(PIVOT.x, PIVOT.y, bob.x, bob.y, { stroke: INK, strokeWidth: 1.5 }),
    d.circle(PIVOT.x, PIVOT.y, 3, { fill: INK }),
    d.circle(bob.x, bob.y, 16, { fill: d.radialGradient(bob.x - 5, bob.y - 6, 22, [[0, "#f4d58a"], [0.6, "#c48a2c"], [1, "#6e4a12"]]) }),
    d.text(`L = ${p.length.toFixed(2)} m    T = 2π√(L/g) = ${period.toFixed(2)} s`, { x: 20, y: 360 }, LABEL),
  ];
}
