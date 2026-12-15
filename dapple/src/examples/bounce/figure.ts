// A drag as a mode: press on the ball to hold it, keeping where on the ball
// you took it so it does not jump to the pointer; move to carry it; release
// to throw it with the last move's velocity. `r` puts it back. Linked from
// USING.md "Worked example" and docs/input-messages.md.
import type { Wake, AcceptsDecl, DeepReadonly, Msg, PointerMsg, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";

export const accepts = {
  time: "request",
  pointer: ["drag", "hover"],
  keys: ["r", "R"],
  hint: "R resets the ball",
} as const satisfies AcceptsDecl;

export const size = { width: 480, height: 320 };

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Free: the ball falls and bounces. Held: it follows the pointer, offset by where it was taken. */
type Mode = { type: "free" } | { type: "held"; dx: number; dy: number };

export interface Model {
  ball: Ball;
  mode: Mode;
  /** The pointer is over the ball (for the cursor). */
  hover: boolean;
}

const R = 26;
const FLOOR = 280;
const GRAVITY = 0.45;
const BOUNCE = 0.7;
const START: Ball = { x: 140, y: FLOOR - R, vx: 0, vy: 0 };
/** Slower than this off the floor (pixels a tick) and the ball no longer bounces: it rests. */
const REST_VY = 1;
/** Slower than this along the floor and it no longer rolls. */
const REST_VX = 0.05;

export function init(_u: UpdateTools<typeof accepts>): Model {
  return { ball: START, mode: { type: "free" }, hover: false };
}

/** One tick of flight: gravity, then the walls and floor push back. */
function fall(b: DeepReadonly<Ball>): Ball {
  const vy = b.vy + GRAVITY;
  const x = Math.min(Math.max(b.x + b.vx, R), size.width - R);
  const y = Math.min(b.y + vy, FLOOR - R);
  const hitWall = x !== b.x + b.vx;
  const hitFloor = y === FLOOR - R && vy > 0;
  return { x, y, vx: (hitWall ? -b.vx * BOUNCE : b.vx) * (hitFloor ? 0.96 : 1), vy: hitFloor ? -vy * BOUNCE : vy };
}

/** On the floor and too slow to bounce or roll: the ball stops, so `tick` can return the same model. */
function settle(b: Ball): Ball {
  return b.y === FLOOR - R && Math.abs(b.vy) < REST_VY && Math.abs(b.vx) < REST_VX ? { ...b, vx: 0, vy: 0 } : b;
}

function onPointer(model: DeepReadonly<Model>, msg: PointerMsg, u: UpdateTools<typeof accepts>): Model {
  switch (msg.phase) {
    case "down":
      if (!msg.targets.includes("ball")) return model;
      u.handled("grab");
      return { ...model, mode: { type: "held", dx: msg.x - model.ball.x, dy: msg.y - model.ball.y } };
    case "move": {
      const { mode, ball } = model;
      if (mode.type === "free") {
        const hover = msg.targets.includes("ball");
        return hover === model.hover ? model : { ...model, hover };
      }
      u.handled("drag");
      const x = msg.x - mode.dx;
      const y = msg.y - mode.dy;
      return { ...model, ball: { x, y, vx: x - ball.x, vy: y - ball.y } };
    }
    case "up":
      if (model.mode.type !== "held") return model;
      u.handled("throw");
      return { ...model, mode: { type: "free" } };
    case "leave":
      return model;
  }
}

function onKeyDown(model: DeepReadonly<Model>, key: string, u: UpdateTools<typeof accepts>): Model {
  if (key.toLowerCase() !== "r") return model;
  u.handled("reset");
  return init(u);
}

export function wake(model: DeepReadonly<Model>): Wake {
  const b = model.ball;
  return model.mode.type === "held" || (b.y === FLOOR - R && b.vx === 0 && b.vy === 0) ? "never" : "next";
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick": {
      const b = model.ball;
      // Held, or at rest: the same model, so nothing redraws.
      if (model.mode.type === "held" || (b.y === FLOOR - R && b.vx === 0 && b.vy === 0)) return model;
      return { ...model, ball: settle(fall(b)) };
    }
    case "pointer":
      return onPointer(model, msg, u);
    case "key":
      return msg.phase === "down" ? onKeyDown(model, msg.key, u) : model;
  }
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  const { ball, mode } = model;
  // How high the ball is, 0 on the floor to 1 at the top; a throw can carry it above the canvas, so clamp it.
  const lift = Math.min(1, Math.max(0, (FLOOR - R - ball.y) / FLOOR));
  d.cursor(mode.type === "held" ? "grabbing" : model.hover ? "grab" : "default");
  return [
    d.background("#f3eee4"),
    d.rect(0, FLOOR, size.width, size.height - FLOOR, { fill: "#d9cfbd" }),
    d.ellipse(ball.x, FLOOR + 2, R * (1 - lift * 0.5), 5 * (1 - lift * 0.6), { fill: `rgba(70,50,30,${0.35 - lift * 0.25})` }),
    d.circle(ball.x, ball.y, R, {
      fill: d.radialGradient(ball.x - R / 3, ball.y - R / 3, R * 1.4, [[0, "#ffb489"], [0.5, "#e2572f"], [1, "#8f2a14"]]),
      name: "ball",
    }),
    d.text(mode.type === "held" ? "let go to throw" : "drag the ball and throw it · r resets", { x: 16, y: 16 }, { fontSize: 13, fill: "#6b5d4a" }),
  ];
}
