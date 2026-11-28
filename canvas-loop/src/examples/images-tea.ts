// An image file beside the sketch, drawn (docs/draw-images.md):
//
//   - `import badge from "./images-badge.png"` is the file's bytes, and
//     `export const images = { badge }` declares it; the runtime decodes it
//     once, before `init`.
//   - `v.image("badge")` is the decoded image as a Picture: its `width` and
//     `height` are the file's, and `place` sets it down like any picture, at
//     any scale or angle inside `v.at`, tinted or faded with `place`'s options.
//   - the big badge is named `badge`; a click on it spins it once.
import type { DeepReadonly, Msg, RootDrawing, Util, View } from "@ianbicking/canvas-loop";
import badge from "./images-badge.png";

export const canvas = { width: 360, height: 220 };

export const images = { badge };

export interface Model {
  /** A click on the badge asked for a spin; the next `tick` starts it at its `t`. */
  pending: boolean;
  /** When the last spin started, in seconds; undefined before any. */
  spunAt: number | undefined;
  /** Seconds into the last spin, up to `SPIN`: once it gets there, `tick` returns the same model. */
  spun: number;
}

const SPIN = 0.8;
const BIG = 2;
const CENTRE = { x: 110, y: 110 } as const;

export function init(): Model {
  return { pending: false, spunAt: undefined, spun: 0 };
}

export function update(model: DeepReadonly<Model>, msg: Msg, u: Util): Model {
  switch (msg.type) {
    case "tick":
      if (model.pending) return { pending: false, spunAt: msg.t, spun: 0 };
      if (model.spunAt === undefined || model.spun >= SPIN) return model;
      return { ...model, spun: Math.min(SPIN, msg.t - model.spunAt) };
    case "pointer":
      if (msg.phase !== "down") return model;
      if (!msg.targets.includes("badge")) return model;
      u.handled("spin");
      return { ...model, pending: true };
    case "param":
    case "key":
    case "wheel":
    case "pinch":
    case "html":
    case "trigger":
      return model;
  }
}

/** The big badge's turn: one full turn over `SPIN` seconds after a click, eased out. */
function turn(v: View, model: DeepReadonly<Model>): number {
  if (model.spunAt === undefined) return 0;
  return v.ease("out-cubic", model.spun / SPIN) * Math.PI * 2;
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const pic = v.image("badge");
  const [w, h] = [pic.width, pic.height];
  return [
    v.background("#f1ede4"),
    v.at({ translate: [CENTRE.x, CENTRE.y], rotate: turn(v, model), scale: BIG, name: "badge" }, [v.place(pic, -w / 2, -h / 2)]),
    v.column({ x: 230, y: 40, gap: 14 }, [1, 0.75, 0.5].map((s, i) => v.at({ scale: s }, [v.place(pic, 0, 0, { opacity: 1 - i * 0.3 })]))),
    v.place(pic, 300, 150, { tint: "oklch(0.55 0.15 250 / 0.6)" }),
    v.text(`${w}×${h} px, drawn at ${BIG}×`, { x: CENTRE.x, y: 200 }, { size: 12, fill: "#57534e", align: "center" }),
  ];
}
