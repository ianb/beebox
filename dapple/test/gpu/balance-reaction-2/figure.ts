// Balancing a chemical equation, for a learner of about 12-15.
//
// The learner picks a reaction and types a whole-number coefficient (1-12) in
// front of each substance. The symbol draws each side's molecules, repeated
// by coefficient, and tallies every element on each side. Pointing at a tally
// row lights up that element's atoms; clicking a row keeps it lit. When every
// element matches, the banner turns green and a few atoms burst out of it.
import type { AcceptsDecl, DeepReadonly, Msg, ParamValues, ParamsDecl, PointerMsg, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";
import { analyze, REACTION_LABELS } from "./chem-tea.js";
import type { Analysis, El } from "./chem-tea.js";
import { paint, type Model } from "./draw-tea.js";
import { H, tallyRowAt, W } from "./layout-tea.js";

const coefficient = <const N extends number>(n: N) =>
  ({
    type: "number",
    min: 1,
    max: 12,
    step: 1,
    default: 1,
    control: "field",
    label: `Number ${n}`,
    hint: "How many of this molecule (1-12)",
    panel: false,
  }) as const;

const params = {
  reaction: { notify: true, type: "select", options: REACTION_LABELS, default: REACTION_LABELS[0], label: "Reaction", panel: false },
  c1: coefficient(1),
  c2: coefficient(2),
  c3: coefficient(3),
  c4: coefficient(4),
} as const satisfies ParamsDecl;

export const accepts = { time: "always", pointer: ["down", "hover"], params } as const satisfies AcceptsDecl;

export const size = { width: W, height: H };
export type Params = ParamValues<typeof params>;

export type { Model };

export function analysisOf(p: DeepReadonly<Params>): Analysis {
  return analyze(p.reaction, [p.c1, p.c2, p.c3, p.c4]);
}

function answerKey(analysis: Analysis): string {
  return [analysis.reaction.label, ...[...analysis.left, ...analysis.right].map((s) => s.coefficient)].join(",");
}

export function init(): Model {
  return { tick: 0, hover: null, pinned: null, balancedAt: null, balancedKey: "" };
}

function elementAt(p: DeepReadonly<Params>, x: number, y: number): El | null {
  const { tallies } = analysisOf(p);
  const row = tallyRowAt(tallies.length, x, y);
  return row === null ? null : (tallies[row]?.el ?? null);
}

function onTick(model: DeepReadonly<Model>, tick: number, p: DeepReadonly<Params>): Model {
  const analysis = analysisOf(p);
  if (!analysis.balanced) return { ...model, tick, balancedAt: null, balancedKey: "" };
  const key = answerKey(analysis);
  if (model.balancedAt !== null && model.balancedKey === key) return { ...model, tick };
  return { ...model, tick, balancedAt: tick, balancedKey: key };
}

function onPointer(model: DeepReadonly<Model>, msg: PointerMsg, u: UpdateTools<typeof accepts>): Model {
  switch (msg.phase) {
    case "move": {
      const hover = elementAt(u.params, msg.x, msg.y);
      if (hover !== null) u.handled(`point-at-${hover}`);
      return hover === model.hover ? model : { ...model, hover };
    }
    case "down": {
      const el = elementAt(u.params, msg.x, msg.y);
      if (el === null) return model.pinned === null ? model : { ...model, pinned: null };
      u.handled(model.pinned === el ? `unpin-${el}` : `pin-${el}`);
      return { ...model, pinned: model.pinned === el ? null : el };
    }
    case "up":
    case "leave":
      return model;
  }
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick":
      return onTick(model, msg.tick, u.params);
    case "pointer":
      return onPointer(model, msg, u);
    case "param":
      return msg.name === "reaction" ? { ...model, hover: null, pinned: null } : model;
  }
}

export function draw(d: DrawTools, model: DeepReadonly<Model>, p: Params): RootDrawing {
  return paint(d, { model, analysis: analysisOf(p) });
}
