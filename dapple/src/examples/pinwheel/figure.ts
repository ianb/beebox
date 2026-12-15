// A gust spins a paper pinwheel until it coasts to rest. See docs/start.md#the-contract.
import type { AcceptsDecl, DrawTools, Msg, UpdateTools, Wake } from "@ianb/dapple";

export const size = { width: 450, height: 300 };
export const accepts = {
  time: "request",
  pointer: ["down"],
  keys: [" "], hint: "Space for wind",
  params: {
    strength: { type: "number", min: 4, max: 16, step: 1, default: 10 },
    gust: { type: "button", label: "Blow" },
  },
} as const satisfies AcceptsDecl;

interface Model { angle: number; speed: number; gusts: number }

export function init(): Model {
  return { angle: 0, speed: 0, gusts: 0 };
}

export function update(
  m: Model, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>,
): Model {
  switch (msg.type) {
    case "tick":
      return { ...m, angle: (m.angle + m.speed) % 360, speed: Math.max(0, m.speed - 0.25) };
    case "pointer":
    case "key":
    case "button":
      if (msg.type === "pointer" && msg.target !== "wheel") return m;
      if (msg.type === "key" && msg.phase === "up") return m;
      u.handled("blow");
      return { ...m, speed: u.params.strength, gusts: m.gusts + 1 };
  }
}

export function wake(m: Model): Wake {
  return m.speed > 0 ? "next" : "never";
}

export function summary(m: Model) {
  return { gusts: m.gusts };
}

const sail = [[0, 0], [-34, -66], [34, -90], [34, -30]] as const;
const colors = ["#e34c38", "#ef9820", "#12857e", "#32569b"];

export function draw(d: DrawTools<typeof accepts>, m: Model) {
  const paper = d.symbol({ key: "paper" }, () =>
    [0, 90, 180, 270].map((rotate, i) => d.group({ rotate }, [
      d.polygon(sail, { fill: colors[i] ?? "gold" }),
      d.polygon([[0, 0], [-34, -66], [34, -30]], { fill: "#fff", opacity: 0.35 }),
    ])),
  );
  return d.group({ translate: [225, 150] }, [
    d.rect(-225, -150, 450, 300, { fill: "#fff4da" }),
    m.speed > 0 && d.curve([[-206, -12], [-172, -32], [-130, -20], [-108, -26]], false, {
      stroke: "#418f9b", strokeWidth: 4 + m.speed, brush: "ink",
      gesture: { pressure: "press", wobble: 3, seed: 7 },
    }),
    d.rect(-5, 0, 10, 150, { fill: "#764733" }),
    d.group({ rotate: m.angle, name: "wheel" }, [
      d.use(paper, 0, 0),
      d.circle(0, 0, 10, { fill: "#382f42" }),
      d.circle(0, 0, 5, { fill: "#ffe389" }),
    ]),
    d.text(`Gusts: ${m.gusts}`, { x: 0, y: -138 }, {
      align: "center", fontSize: 18, fill: "#382f42",
    }),
  ]);
}
