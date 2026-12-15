// Effects, masks, blends and tween in one small night scene:
//
//   - distant hills under `effects: { blur }`
//   - a lamp whose light is a `glow` composited with `blend: "screen"`
//   - a sign card lifted off the wall with a `shadow`
//   - the lake's reflection of the lamp, faded downward by `d.mask` with a gradient
//   - a firefly whose path is `d.tweenPoint` keyframes with eases, drawn with `blend: "add"`
//   - an old photo inset with `saturation` and `sepia`
//
// Linked from docs/effects.md, docs/effect-glow.md and
// docs/draw-layout.md (`mask`).
import type { AcceptsDecl, DeepReadonly, Drawing, Msg, RootDrawing, UpdateTools, Vec2, DrawTools } from "@ianb/dapple";

export const accepts = { time: "always" } as const satisfies AcceptsDecl;

export const size = { width: 480, height: 320 };

export interface Model {
  tick: number;
}

export function init(_u: UpdateTools<typeof accepts>): Model {
  return { tick: 0 };
}

export function update(_model: DeepReadonly<Model>, msg: Msg<typeof accepts>, _u: UpdateTools<typeof accepts>): Model {
  return { tick: msg.tick };
}

const HILLS: Vec2[] = [
  [0, 190],
  [70, 150],
  [150, 175],
  [240, 130],
  [330, 170],
  [410, 140],
  [480, 165],
  [480, 210],
  [0, 210],
];

// The firefly loops every 120 ticks: out along the shore, up, and back.
const FLIGHT: readonly (readonly [number, readonly number[]])[] = [
  [0, [300, 150]],
  [40, [430, 130]],
  [70, [400, 100]],
  [120, [300, 150]],
];

function sky(d: DrawTools): Drawing {
  return [
    d.background(d.linearGradient(0, 0, 0, 210, [
      [0, "#0b1030"],
      [1, "#2a2f5a"],
    ])),
    d.group({ effects: { blur: 3 }, opacity: 0.9 }, d.polygon(HILLS, { fill: "#1b2140" })),
  ];
}

function lake(d: DrawTools): Drawing {
  // The lamp's reflection, fading out as it goes down into the water.
  const fade = d.linearGradient(0, 210, 0, 320, [
    [0, "rgba(0,0,0,0.8)"],
    [1, "rgba(0,0,0,0)"],
  ]);
  return [
    d.rect(0, 210, 480, 110, { fill: "#101633" }),
    d.mask(
      d.rect(0, 210, 480, 110, { fill: fade }),
      d.group({ effects: { blur: 4 } }, d.rect(222, 214, 16, 90, { fill: "#ffd84a" })),
    ),
  ];
}

function lamp(d: DrawTools): Drawing {
  return [
    d.rect(227, 110, 6, 100, { fill: "#30344f" }),
    d.group({ effects: { glow: { blur: 18, color: "#ffd84a", strength: 3 } }, blend: "screen" }, [
      d.circle(230, 104, 9, { fill: "#fff2b0" }),
    ]),
  ];
}

function sign(d: DrawTools): Drawing {
  return d.group({ effects: { shadow: { x: 5, y: 7, blur: 6, color: "rgba(0,0,0,0.55)" } } }, [
    d.roundRect(330, 30, 120, 54, 6, { fill: "#f3ead2" }),
    d.text("Night Lake", { x: 390, y: 57 }, { fontSize: 16, align: "center", valign: "middle", fill: "#3a2f1c" }),
  ]);
}

function photo(d: DrawTools): Drawing {
  return d.group({ effects: { saturation: 0.2, sepia: 0.6, shadow: { x: 3, y: 4, blur: 4, color: "rgba(0,0,0,0.5)" } } }, [
    d.rect(20, 30, 110, 80, { fill: "#ffffff" }),
    d.rect(26, 36, 98, 56, { fill: "#4aa3df" }),
    d.circle(95, 55, 7, { fill: "#ffcc33" }),
    d.polygon([[26, 92], [60, 66], [90, 92]], { fill: "#2e8b57" }),
    d.text("summer", { x: 75, y: 101 }, { fontSize: 9, align: "center", valign: "middle", fill: "#444444" }),
  ]);
}

function firefly(d: DrawTools, tick: number): Drawing {
  const [x = 0, y = 0] = d.tweenPoint(FLIGHT, tick % 120, "in-out");
  const pulse = d.tween([[0, 0.4], [10, 1], [20, 0.4]], tick % 20);
  return d.group({ effects: { glow: { blur: 10, color: "#b7ff5a", strength: 5 } }, blend: "add", opacity: pulse, isolate: true }, [
    d.circle(x, y, 4, { fill: "#e8ffb0" }),
  ]);
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  return [
    sky(d),
    lake(d),
    lamp(d),
    sign(d),
    photo(d),
    firefly(d, model.tick),
  ];
}
