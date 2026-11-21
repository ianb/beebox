// Creatures that move like living things with the `/creature` helpers: two
// walkers on a `walkGait`, each foot planted while the body passes over it,
// then lifted and swung to its next spot, knees bent with `twoBone`, settling
// when they stop; faces that `blink` and `breath`e on
// their own seeds; a smith whose hammer `strike`s with wind-up and recoil;
// and a kite whose tail `trail`s its path. Linked from TEA.md "Helpers".
import type { DeepReadonly, Drawing, Msg, RootDrawing, Vec2, View } from "@ianbicking/canvas-loop";
import { blink, breath, strike, sway, trail, walkGait } from "@ianbicking/canvas-loop/creature";
import { oklch } from "@ianbicking/canvas-loop/color";
import { twoBone } from "@ianbicking/canvas-loop/geometry";
import { cycle, walk } from "@ianbicking/canvas-loop/motion";
import type { Walk } from "@ianbicking/canvas-loop/motion";

export const canvas = { width: 520, height: 320 };

const GROUND = 260;
const LOOP = 10;
/** Two walkers: one steady, one stopping to look about. */
const WALKS: readonly Walk[] = [
  walk([{ at: [-30, GROUND] }, { at: [550, GROUND] }], { start: 0, speed: 70 }),
  walk([{ at: [560, GROUND] }, { at: [330, GROUND], wait: 2.5 }, { at: [-40, GROUND], speed: 110 }], { start: 0.5, speed: 60 }),
];
const COATS = [oklch([0.6, 0.14, 25]), oklch([0.55, 0.12, 250])] as const;
const SMITH: Vec2 = [120, GROUND];

export interface Model {
  t: number;
}

export function init(): Model {
  return { t: 0 };
}

export function update(model: DeepReadonly<Model>, msg: Msg): Model {
  switch (msg.type) {
    case "tick":
      return { t: msg.t };
    case "mousedown":
    case "mouseup":
    case "mousemove":
    case "keydown":
    case "keyup":
    case "param":
    case "mouseleave":
    case "trigger":
      return { t: model.t };
  }
}

/** A face at (x, y): eyes that blink, on this creature's seed. */
function face(v: View, at: { x: number; y: number; t: number; seed: number; dir: number }): Drawing {
  const shut = blink(at.t, { seed: at.seed });
  return [
    v.circle(at.x, at.y, 9, { fill: "#f2d3b0" }),
    [-3, 3].map((k) => v.ellipse(at.x + k + at.dir * 2, at.y - 1, 1.4, 1.6 * (1 - shut) + 0.2, { fill: "#2a2b40" })),
  ];
}

function walker(v: View, w: Walk, i: number, t: number): Drawing {
  const g = walkGait(w, t, { stepLength: 18 });
  const { p, heading } = g.pose;
  const dir = Math.cos(heading) >= 0 ? 1 : -1;
  // Standing, they breathe and shift their weight; walking, they dip after each footfall and lean in.
  const idle = g.amp < 0.05 ? { rise: breath(t, { seed: i }) * 1.5, shift: sway(t, { seed: i }) * 2 } : { rise: 0, shift: 0 };
  const hip: Vec2 = [p[0] + idle.shift, p[1] - 29.5 + g.bob * 2 - idle.rise];
  const lean = g.lean * 0.1 * dir;
  const shoulder: Vec2 = [hip[0] + lean * 26, hip[1] - 22];
  // Each leg: from the hip to its foot, the knee bent forward; a planted foot holds still on the ground.
  const leg = (k: 0 | 1, shade: string): Drawing => {
    const f = g.feet[k];
    const target: Vec2 = [hip[0] + f.x * dir, p[1] - 3 - f.lift * 6];
    const { joint, end } = twoBone(hip, target, { upper: 14, lower: 14, bend: dir > 0 ? -1 : 1 });
    return [
      v.path([["move", hip[0], hip[1]], ["line", joint[0], joint[1]], ["line", end[0], end[1]]], { stroke: shade, weight: 4.5, cap: "round", join: "round" }),
      v.ellipse(end[0] + 3 * dir, end[1] + 1.5, 5, 2.4, { fill: "#2a2b40" }),
    ];
  };
  const arm = (s: number, shade: string): Drawing => {
    const a = Math.PI / 2 - s * 0.6 * dir;
    const elbow: Vec2 = [shoulder[0] + Math.cos(a) * 10, shoulder[1] + Math.sin(a) * 10];
    const hand: Vec2 = [elbow[0] + Math.cos(a - 0.4 * dir) * 9, elbow[1] + Math.sin(a - 0.4 * dir) * 9];
    return [v.path([["move", shoulder[0], shoulder[1]], ["line", elbow[0], elbow[1]], ["line", hand[0], hand[1]]], { stroke: shade, weight: 3.5, cap: "round", join: "round" }), v.circle(hand[0], hand[1], 2.2, { fill: "#f2d3b0" })];
  };
  const coat = COATS[i] ?? "#888";
  return [
    v.ellipse(p[0], p[1] + 1, 13, 3, { fill: "rgba(0,0,0,0.15)" }),
    leg(1, "#4a4552"),
    arm(g.arms[1], "#8a5a4a"),
    v.path([["move", hip[0] - 7, hip[1] + 2], ["line", shoulder[0] - 7, shoulder[1]], ["line", shoulder[0] + 7, shoulder[1]], ["line", hip[0] + 7, hip[1] + 2], ["close"]], { fill: coat }),
    leg(0, "#3a3542"),
    arm(g.arms[0], "#a86a5a"),
    face(v, { x: shoulder[0] + dir, y: shoulder[1] - 11, t, seed: 10 + i, dir }),
  ];
}

function smith(v: View, t: number): Drawing {
  const blow = strike(cycle(t, 1.1).u);
  const [x, y] = SMITH;
  const shoulder: Vec2 = [x + 6, y - 50];
  // The arm points down at the anvil at rest and contact (lift 0), up overhead at the top of the wind-up.
  const a = 0.95 - blow.lift * 2.3;
  const hand: Vec2 = [shoulder[0] + Math.cos(a) * 22, shoulder[1] + Math.sin(a) * 22];
  const head: Vec2 = [hand[0] + Math.cos(a) * 15, hand[1] + Math.sin(a) * 15];
  const squash = 1 - blow.impact * 0.08;
  return [
    v.rect(x + 16, y - 25, 34, 25, { fill: "#2a2b40" }),
    v.at({ translate: [x, y], scale: [1 / squash, squash] }, [v.rect(-8, -56, 16, 56, { fill: "#6b4a3a" })]),
    v.line(shoulder[0], shoulder[1], hand[0], hand[1], { stroke: "#6b4a3a", weight: 4, cap: "round" }),
    v.line(hand[0], hand[1], head[0], head[1], { stroke: "#7a5a2a", weight: 2.5 }),
    v.at({ translate: head, rotate: a }, v.rect(-3, -6, 6, 12, { fill: "#4a4a52" })),
    face(v, { x, y: y - 66, t, seed: 3, dir: 1 }),
    blow.impact > 0.5 && v.text("clang", { x: x + 44, y: y - 36 }, { size: 12, fill: "#c25a2a", style: "italic" }),
  ];
}

function kite(v: View, t: number): Drawing {
  const head = (s: number): readonly [number, number] => [300 + Math.sin(s * 0.7) * 120, 80 + Math.sin(s * 1.3) * 30];
  const links = trail(t, { head, links: 10, lag: 0.08 });
  const [kx, ky] = links[0] ?? [0, 0];
  return [
    v.curve(links, false, { stroke: "#c25a2a", weight: 2 }),
    links.slice(1).map(([x, y], i) => v.circle(x, y, 2.5, { fill: i % 2 === 0 ? "#f2c14a" : "#4a7fc2" })),
    v.polygon([[kx, ky - 14], [kx + 10, ky], [kx, ky + 16], [kx - 10, ky]], { fill: "#e0574a" }),
  ];
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const t = cycle(model.t, LOOP).t;
  return [
    v.background(v.linearGradient(0, 0, 0, GROUND, [[0, "#9ec3e6"], [1, "#f3e2c4"]])),
    v.rect(0, GROUND, 520, 60, { fill: "#7a9a5a" }),
    kite(v, model.t),
    smith(v, model.t),
    WALKS.map((w, i) => walker(v, w, i, t)),
  ];
}
