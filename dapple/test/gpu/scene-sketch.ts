// A small TEA sketch drawn with the draft 2.2 DrawTools, for the scene runner's tests.
import type { AcceptsDecl, Drawing, Msg, RootDrawing, DrawTools } from "../../src/core/tea.js";

export const size = { width: 160, height: 120 };
const params = { speed: { type: "number", min: 0, max: 2, default: 1 } } as const;

export const accepts = { time: "always", params } as const satisfies AcceptsDecl;

export function init(): { t: number } {
  return { t: 0 };
}

export function update(model: { t: number }, msg: Msg<typeof accepts>): { t: number } {
  return msg.type === "tick" ? { t: model.t + 1 } : model;
}

export function draw(d: DrawTools, model: { t: number }): RootDrawing {
  const out: Drawing[] = [];
  out.push(d.background("#f4efe4"));
  out.push(d.group({ translate: [80, 60], rotate: (model.t * 0.1) * (180 / Math.PI) }, d.rect(-30, -20, 60, 40, { fill: "#2a9d8f", stroke: "#264653", strokeWidth: 3 })));
  out.push(d.group({ effects: { glow: { blur: 4, color: "#ffd166" } } }, d.circle(30, 30, 12, { fill: "#e63946" })));
  out.push(d.curve([[10, 100], [60, 90], [110, 108]], false, { stroke: "#1d2a44", strokeWidth: 5, brush: "pencil" }));
  out.push(d.use(d.symbol({ key: "badge", width: 30, height: 16 }, () => d.rect(0, 0, 30, 16, { fill: "#2a9d8f" })), 120, 96));
  out.push(d.text(`t ${model.t}`, { x: 120, y: 10 }, { fontSize: 12 }));
  // Logs on one frame only, so the capture test can show a logged frame is captured and others are skipped.
  if (model.t === 2) d.log("t", model.t);
  return out;
}
