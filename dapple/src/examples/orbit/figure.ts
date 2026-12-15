// Every param kind except text, and where params end: `speed-scale` (number),
// `show-orbits` (boolean), `focus` (select) and `reset` (button). `reset`
// restores the model (the planets, the selection) and leaves the params as
// they are: params are the runtime's store, the model is the figure's. Click a
// moving planet by its name to select it; ArrowUp and ArrowDown change its
// speed. Linked from docs/contract.md and docs/input-params.md.
import type { Wake, AcceptsDecl, DeepReadonly, Drawing, Msg, ParamValues, ParamsDecl, RootDrawing, TextOptions, UpdateTools, DrawTools } from "@ianb/dapple";

const params = {
  "speed-scale": { type: "number", min: 0, max: 3, default: 1, step: 0.1 },
  "show-orbits": { type: "boolean", default: true },
  focus: { type: "select", options: ["Mercury", "Venus", "Earth"], default: "Mercury" },
  reset: { type: "button" },
} as const satisfies ParamsDecl;

export const accepts = {
  time: "request",
  pointer: ["down"],
  keys: ["ArrowUp", "ArrowDown"],
  hint: "↑ ↓ change a selected planet's speed",
  params,
} as const satisfies AcceptsDecl;

export const size = { width: 500, height: 400 };
type Params = ParamValues<typeof params>;

interface Planet {
  name: string;
  orbit: number;
  /** Where it is on its orbit, radians; each tick adds its speed times speed-scale. */
  angle: number;
  /** Radians per tick at speed-scale 1. */
  speed: number;
  size: number;
  color: string;
}

type Mode = { type: "idle" } | { type: "selected"; name: string };

export interface Model {
  planets: readonly Planet[];
  mode: Mode;
}

const SUN = { x: 250, y: 200 } as const;
const STEP = 0.01;
const HUD: TextOptions = { fontSize: 13, fill: "#cbd5e1" };

export function init(): Model {
  return {
    planets: [
      { name: "Mercury", orbit: 60, angle: 0, speed: 0.03, size: 6, color: "#d6a46a" },
      { name: "Venus", orbit: 100, angle: 2.1, speed: -0.018, size: 9, color: "#e8d6a8" },
      { name: "Earth", orbit: 150, angle: 4.2, speed: 0.01, size: 10, color: "#4f8fd8" },
    ],
    mode: { type: "idle" },
  };
}

function position(planet: DeepReadonly<Planet>): [number, number] {
  return [SUN.x + planet.orbit * Math.cos(planet.angle), SUN.y + planet.orbit * Math.sin(planet.angle)];
}

/** The selected planet's speed one step further from zero, or one step nearer. */
function nudge(model: DeepReadonly<Model>, at: { name: string; dir: 1 | -1 }): Model {
  const planets = model.planets.map((p) => (p.name === at.name ? { ...p, speed: p.speed + at.dir * Math.sign(p.speed) * STEP } : p));
  return { ...model, planets };
}

export function wake(_model: DeepReadonly<Model>, p: Params): Wake {
  return p["speed-scale"] === 0 ? "never" : "next";
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick": {
      // Advancing the angle (not computing it from the tick) keeps a planet in
      // place when speed-scale changes, and lets reset put it back.
      const scale = u.params["speed-scale"];
      return { ...model, planets: model.planets.map((p) => ({ ...p, angle: p.angle + p.speed * scale })) };
    }
    case "pointer": {
      const hit = model.planets.find((p) => msg.targets.includes(`planet-${p.name}`));
      if (hit !== undefined) {
        u.handled(`select ${hit.name}`);
        return { ...model, mode: { type: "selected", name: hit.name } };
      }
      if (model.mode.type === "idle") return model;
      u.handled("deselect");
      return { ...model, mode: { type: "idle" } };
    }
    case "key": {
      if (msg.phase !== "down") return model;
      const dir = msg.key === "ArrowUp" ? 1 : -1;
      if (model.mode.type !== "selected") return model;
      u.handled(dir === 1 ? "faster" : "slower");
      return nudge(model, { name: model.mode.name, dir });
    }
    case "button":
      u.handled("reset");
      return init();
  }
}

function drawPlanet(d: DrawTools, a: { planet: DeepReadonly<Planet>; at: [number, number]; selected: boolean }): Drawing {
  const [x, y] = a.at;
  const { size: planetSize, color, name } = a.planet;
  return [
    a.selected && d.circle(x, y, planetSize + 7, { stroke: "#f8fafc", strokeWidth: 1.5 }),
    // A larger transparent disc under the same name gives a fingertip room.
    d.circle(x, y, Math.max(planetSize + 6, 20), { fill: "transparent", name: `planet-${name}` }),
    d.circle(x, y, planetSize, { fill: d.radialGradient(x - planetSize * 0.4, y - planetSize * 0.4, planetSize * 1.6, [[0, "#ffffff"], [0.25, color], [1, "#0b1020"]]), name: `planet-${name}` }),
  ];
}

export function draw(d: DrawTools, model: DeepReadonly<Model>, p: Params): RootDrawing {
  const scale = p["speed-scale"];
  const focus = model.planets.find((pl) => pl.name === p.focus);
  const selected = model.mode.type === "selected" ? model.mode.name : "none";
  return [
    d.background("#0b1020"),
    p["show-orbits"] && model.planets.map((pl) => d.circle(SUN.x, SUN.y, pl.orbit, { stroke: "#26324f", strokeWidth: 1 })),
    d.circle(SUN.x, SUN.y, 20, { fill: "#fcd34d", effects: { glow: { blur: 18, color: "#f59e0b", strength: 2 } } }),
    model.planets.map((pl) => drawPlanet(d, { planet: pl, at: position(pl), selected: pl.name === selected })),
    d.column({ x: 12, y: 12, gap: 4 }, [
      d.text(`speed ×${scale.toFixed(1)}   selected: ${selected}`, { x: 0, y: 0 }, HUD),
      focus !== undefined && d.text(`${focus.name}: ${Math.abs(focus.speed).toFixed(3)} rad per tick`, { x: 0, y: 0 }, HUD),
    ]),
  ];
}
