// Wash and hatching on one still life: wash wants fields of color, hatching
// wants a range of tone. Each object is a flat color lit from the left, from
// highlight to core shadow, so the scene gives both looks what they need.
// Linked from docs/effects.md.
import type { AcceptsDecl, Drawing, ParamValues, RootDrawing, DrawTools } from "@ianb/dapple";

export const accepts = {
  params: {
    look: { type: "select", options: ["plain", "wash", "hatching"], default: "wash", label: "Look" },
  },
} as const satisfies AcceptsDecl;

export const size = { width: 560, height: 380 };

const TABLE = 262;

/** A left-lit fill across [x0, x1]: highlight, the color, then its shadow. */
function lit(d: DrawTools, at: { x0: number; x1: number }, tones: readonly [string, string, string]): ReturnType<DrawTools["linearGradient"]> {
  return d.linearGradient(at.x0, 0, at.x1, 0, [[0, tones[0]], [0.35, tones[1]], [1, tones[2]]]);
}

function scene(d: DrawTools): Drawing[] {
  return [
    d.rect(0, 0, 560, TABLE, { fill: lit(d, { x0: 0, x1: 560 }, ["#efe6d2", "#d9cdb4", "#9c917c"]) }),
    d.rect(0, TABLE, 560, 120, { fill: lit(d, { x0: 0, x1: 560 }, ["#c98f5a", "#a8703f", "#6b4426"]) }),
    // Cast shadows fall to the right, on the table.
    d.group({ effects: { blur: 4 } }, [
      d.ellipse(205, 284, 70, 12, { fill: "rgba(50,30,15,0.55)" }),
      d.ellipse(372, 282, 64, 11, { fill: "rgba(50,30,15,0.55)" }),
      d.ellipse(470, 290, 34, 8, { fill: "rgba(50,30,15,0.55)" }),
    ]),
    // A blue mug: body, rim and handle.
    d.path("M110 140 Q96 200 120 276 L220 276 Q244 200 230 140 Z", { fill: lit(d, { x0: 100, x1: 240 }, ["#9cc0e6", "#3f6fa8", "#1b3156"]) }),
    d.ellipse(170, 140, 60, 10, { fill: "#20365c" }),
    d.path("M228 160 Q278 170 236 236", { stroke: "#284a7a", strokeWidth: 10, strokeLinecap: "round" }),
    // A pear and an orange.
    d.path("M330 270 Q300 250 322 214 Q338 190 336 160 Q352 150 362 162 Q364 196 386 220 Q404 252 376 272 Z", { fill: lit(d, { x0: 306, x1: 402 }, ["#eef0a0", "#b7c24a", "#5d6a1c"]) }),
    d.line(350, 160, 356, 142, { stroke: "#4a3420", strokeWidth: 3, strokeLinecap: "round" }),
    d.circle(468, 254, 34, { fill: d.radialGradient(454, 240, 50, [[0, "#ffd08a"], [0.45, "#f08a24"], [1, "#9a4a0c"]]) }),
  ];
}

export function draw(d: DrawTools, _model: undefined, p: ParamValues<typeof accepts.params>): RootDrawing {
  switch (p.look) {
    case "plain":
      return scene(d);
    case "wash":
      return d.group({ effects: { wash: { granulate: 0.5, edges: 0.6, blotch: 0.5, bleed: 2 } } }, scene(d));
    case "hatching":
      return d.group({ effects: { hatching: { amount: 1 } } }, scene(d));
  }
}
