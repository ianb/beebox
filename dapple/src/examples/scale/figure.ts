// A balance with two pans, hit by name (docs/input-hits.md):
//
//   - each pan is a `d.group` named `pan-left` or `pan-right`; click a pan to add
//     a weight. The bowl has `fill: "transparent"`, so its inside takes the hit.
//   - each weight is named from its model id (`weight-3`), inside its pan, so
//     a click on it has `targets` `["weight-3", "pan-left"]`: it removes the
//     weight instead of adding one.
//   - the caption is a column holding a row (docs/draw-layout.md).
//
// `update` never repeats `draw`'s position math, and the inputs file aims by
// `"target"`, so the clicks follow the pans as the beam tilts.
import type { Wake, AcceptsDecl, DeepReadonly, Drawing, Msg, DrawingSymbol, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";

export const accepts = { time: "request", pointer: ["down"] } as const satisfies AcceptsDecl;

export const size = { width: 480, height: 340 };

type Side = "left" | "right";

export interface Model {
  left: readonly number[];
  right: readonly number[];
  nextId: number;
  tilt: number;
}

const PIVOT = { x: 240, y: 70 } as const;
const ARM = 140;
const DROP = 90;
const BOWL = 56;
const FULL = 5;
const INK = "#334155";
const LABEL = { fontSize: 15, fill: INK } as const;
const SMALL = { fontSize: 13, fill: "#64748b" } as const;

/** Where the beam tilts to: positive lowers the left end. */
function targetTilt(model: DeepReadonly<Model>): number {
  return Math.max(-0.35, Math.min(0.35, (model.left.length - model.right.length) * 0.08));
}

/** The model without weight `id`; update checks first that it is still there (two clicks in one tick both name it). */
function remove(model: DeepReadonly<Model>, id: number): Model {
  return { ...model, left: model.left.filter((w) => w !== id), right: model.right.filter((w) => w !== id) };
}

export function init(): Model {
  return { left: [], right: [], nextId: 1, tilt: 0 };
}

export function wake(model: DeepReadonly<Model>): Wake {
  return model.tilt === targetTilt(model) ? "never" : "next";
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick": {
      const to = targetTilt(model);
      // Within a ten-thousandth of a radian (about a hundredth of a pixel at the beam's end) the beam snaps and
      // rests: a resting scale returns the same model, so nothing redraws.
      if (Math.abs(to - model.tilt) < 1e-4) return model.tilt === to ? model : { ...model, tilt: to };
      return { ...model, tilt: model.tilt + (to - model.tilt) * 0.15 };
    }
    case "pointer": {
      const weight = msg.targets.find((t) => t.startsWith("weight-"));
      if (weight !== undefined) {
        const id = Number(weight.slice("weight-".length));
        if (!model.left.includes(id) && !model.right.includes(id)) return model;
        u.handled("remove-weight");
        return remove(model, id);
      }
      const side = msg.targets.includes("pan-left") ? "left" : msg.targets.includes("pan-right") ? "right" : null;
      if (side === null || model[side].length >= FULL) return model;
      u.handled(`add-weight-${side}`);
      return { ...model, [side]: [...model[side], model.nextId], nextId: model.nextId + 1 };
    }
  }
}

/** One pan hanging from a beam end, its weights inside, all under the pan's name. */
function pan(d: DrawTools, opts: { side: Side; end: { x: number; y: number }; weights: readonly number[] }): Drawing {
  const { side, end, weights } = opts;
  const top = end.y + DROP;
  return [
    d.line(end.x, end.y, end.x - BOWL, top, { stroke: INK, strokeWidth: 1.5 }),
    d.line(end.x, end.y, end.x + BOWL, top, { stroke: INK, strokeWidth: 1.5 }),
    d.group({ translate: [end.x, top], name: `pan-${side}` }, [
      d.arc(0, 0, BOWL, 0, 180, { fill: "transparent", stroke: INK, strokeWidth: 3 }),
      weights.map((id, i) => {
        const x = -28 + 14 * i;
        return d.circle(x, Math.sqrt(BOWL * BOWL - x * x) - 11, 7, { fill: "#d4a017", stroke: "#8a6a0c", strokeWidth: 1.5, name: `weight-${id}` });
      }),
    ]),
  ];
}

function caption(d: DrawTools, model: DeepReadonly<Model>): DrawingSymbol {
  const [left, right] = [model.left.length, model.right.length];
  const verdict = left === right ? "balanced" : left > right ? "left is heavier" : "right is heavier";
  return d.symbol({ key: "caption", deps: [left, right] }, () =>
    d.column({ x: PIVOT.x, y: 302, gap: 4, align: "center" }, [
      d.row({ gap: 10, valign: "baseline" }, [
        d.text(`Left ${left} g`, { x: 0, y: 0 }, LABEL),
        d.text("·", { x: 0, y: 0 }, SMALL),
        d.text(`Right ${right} g`, { x: 0, y: 0 }, LABEL),
      ]),
      d.text(`${verdict}: click a pan to add a weight, a weight to take it off`, { x: 0, y: 0 }, SMALL),
    ]),
  );
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  const dx = ARM * Math.cos(model.tilt);
  const dy = ARM * Math.sin(model.tilt);
  return [
    d.background("#f8fafc"),
    d.polygon([[PIVOT.x, PIVOT.y], [PIVOT.x - 30, 300], [PIVOT.x + 30, 300]], { fill: "#cbd5e1" }),
    d.line(PIVOT.x - dx, PIVOT.y + dy, PIVOT.x + dx, PIVOT.y - dy, { stroke: INK, strokeWidth: 5 }),
    pan(d, { side: "left", end: { x: PIVOT.x - dx, y: PIVOT.y + dy }, weights: model.left }),
    pan(d, { side: "right", end: { x: PIVOT.x + dx, y: PIVOT.y - dy }, weights: model.right }),
    // The caption changes only with the weights; a symbol keeps it while the beam swings.
    d.use(caption(d, model), 0, 0),
  ];
}
