import type { DeepReadonly, Msg, RootDrawing, View } from "@ianbicking/canvas-loop";
import { wave } from "@ianbicking/canvas-loop/motion";
import { hash } from "@ianbicking/canvas-loop/random";
import { blink } from "@ianbicking/canvas-loop/creature";
import { ink, outline } from "@/src/lib/helper-shapes.js";

export const canvas = { width: 60, height: 40 };
export function init(): { t: number } { return { t: 0 }; }
export function update(m: DeepReadonly<{ t: number }>, msg: Msg): { t: number } { return msg.type === "tick" ? { t: msg.t } : { t: m.t }; }
export function draw(v: View, m: DeepReadonly<{ t: number }>): RootDrawing {
  return [v.background("#fff"), v.polygon(outline, { fill: ink }), v.circle(30 + wave(m.t, 2) * 10, 20, 3 + hash(1) - blink(m.t, { seed: 1 }), { fill: "#c33" })];
}
export default (cl: { mountSketch: (m: unknown, o: unknown) => () => void }, ctx: { mount: unknown }) =>
  cl.mountSketch(ctx.mount, { module: { canvas, init, update, draw } });
