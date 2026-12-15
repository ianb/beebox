import type { AcceptsDecl, DeepReadonly, DrawTools, Msg, RootDrawing } from "@ianb/dapple";
import { wave } from "@ianb/dapple/motion";
import { hash } from "@ianb/dapple/random";
import { blink } from "@ianb/dapple/creature";
import { gray } from "@ianb/dapple/pixel";
import { regions } from "@ianb/dapple/regions";
import { ink, outline } from "@/src/lib/helper-shapes.js";
import checker from "./checker.png";
import bar from "@/src/lib/bar.png";
import stripe from "./stripe.webp";
import photo from "./photo.jpg";

export const size = { width: 60, height: 40 };
export const accepts = { time: "always" } as const satisfies AcceptsDecl;
export const images = { checker, bar, stripe, photo };
const dots = regions({ key: "dots" }, [{ key: "dot", cullBox: { x: 0, y: 0, w: 60, h: 40 }, draw: (d) => d.circle(56, 20, 2, { fill: gray(0.2) }) }]);
export function init(): { t: number } { return { t: 0 }; }
export function update(m: DeepReadonly<{ t: number }>, msg: Msg<typeof accepts>): { t: number } { return msg.type === "tick" ? { t: msg.t } : { t: m.t }; }
export function draw(d: DrawTools<typeof accepts>, m: DeepReadonly<{ t: number }>): RootDrawing {
  return [
    d.background("#fff"),
    d.polygon(outline, { fill: ink }),
    d.circle(30 + wave(m.t, 2) * 10, 20, 3 + hash(1) - blink(m.t, { seed: 1 }), { fill: "#c33" }),
    d.use(d.image("checker"), 2, 2),
    d.use(d.image("bar"), 48, 32),
    d.use(d.image("stripe"), 52, 2),
    d.use(d.image("photo"), 2, 30),
    d.group({ translate: [0, 0] }, dots(d, { view: { x: 0, y: 0, w: 60, h: 40 }, scale: 1 })),
  ];
}
export default (dapple: { mountFigure: (m: unknown, o: unknown) => () => void }, { mount, figure }: { mount: unknown; figure: { params: unknown } }) =>
  dapple.mountFigure(mount, { initialParams: figure.params });
