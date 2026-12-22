/** Scale the recipe by a fixed step, or from the amount of a core ingredient the cook has. */
import { useId, useState } from "react";
import type { Ingredient } from "../body-model.js";
import type { ScaleBy } from "../cooking.js";
import { displayUnit, formatAmount, scaleFromAmount, weightChoices } from "../quantity.js";
import { FractionText } from "./text.js";

const STEPS = [0.5, 1, 1.5, 2, 3];

/** The id is the short name: `chicken` for "boneless, skinless chicken breast". */
function shortName(ingredient: Ingredient): string {
  return (ingredient.id ?? "").replaceAll(/[_-]+/g, " ");
}

function same(a: ScaleBy | null, b: ScaleBy | null): boolean {
  return a?.id === b?.id && a?.amount === b?.amount && a?.unit === b?.unit;
}

const FIELD = "bg-card-sheet text-card-ink rounded px-2 py-1";

export function ScalePanel({ scale, by, core, onScale }: {
  scale: number;
  by: ScaleBy | null;
  core: readonly Ingredient[];
  onScale: (scale: number, by: ScaleBy | null) => void;
}) {
  const isStep = by === null && STEPS.includes(scale);
  return (
    <div className="mb-3 px-3 py-2 bg-card-tint text-card-ink rounded-lg text-sm flex items-center gap-x-4 gap-y-2 flex-wrap" role="group" aria-label="Scale">
      <div className="flex items-center gap-1 flex-wrap">
        {STEPS.map((step) => (
          <button key={step} type="button" aria-pressed={isStep && scale === step} onClick={() => onScale(step, null)}
            className={`px-3 py-1 rounded ${isStep && scale === step ? "bg-card-pen text-card-paper shadow-sm" : "bg-card-sheet text-card-ink hover:bg-card-tint"}`}>
            {`${String(step)}x`}
          </button>
        ))}
        {isStep ? null : <span className="px-3 py-1 rounded bg-card-pen text-card-paper"><FractionText text={formatAmount(scale)} />x</span>}
      </div>
      {core.length > 0 ? <HaveAmount by={by} core={core} onScale={onScale} /> : null}
    </div>
  );
}

function HaveAmount({ by, core, onScale }: {
  by: ScaleBy | null;
  core: readonly Ingredient[];
  onScale: (scale: number, by: ScaleBy) => void;
}) {
  const inputId = useId();
  // What is being typed, and the scale it started from. A scale set somewhere
  // else since then replaces it.
  const [draft, setDraft] = useState<{ value: ScaleBy; over: ScaleBy | null } | null>(null);
  const current = draft !== null && (same(by, draft.value) || same(by, draft.over)) ? draft.value : by;
  const chosen = core.find((i) => i.id === current?.id) ?? core[0];
  if (chosen === undefined) return null;
  const units = weightChoices(chosen.unit);
  const shown = { id: chosen.id ?? "", amount: current?.amount ?? "", unit: current?.unit ?? displayUnit(chosen.unit) };
  const edit = (patch: Partial<ScaleBy>, base: Ingredient): void => {
    const value = { ...shown, ...patch };
    setDraft({ value, over: by });
    const scale = scaleFromAmount(value, base);
    if (scale !== null) onScale(scale, value);
  };
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <label htmlFor={inputId}>I have</label>
      <input id={inputId} type="text" inputMode="decimal" className={`${FIELD} w-16`} placeholder={chosen.amount}
        value={shown.amount} onChange={(e) => edit({ amount: e.target.value }, chosen)} />
      {units === null ? <span>{shown.unit}</span> : (
        <select aria-label="Unit" className={FIELD} value={shown.unit} onChange={(e) => edit({ unit: e.target.value }, chosen)}>
          {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
        </select>
      )}
      {core.length === 1 ? <span>{shortName(chosen)}</span> : (
        <select aria-label="Ingredient" className={FIELD} value={shown.id}
          onChange={(e) => {
            const next = core.find((i) => i.id === e.target.value);
            if (next !== undefined) edit({ id: e.target.value, amount: "", unit: displayUnit(next.unit) }, next);
          }}>
          {core.map((i) => <option key={i.id} value={i.id ?? ""}>{shortName(i)}</option>)}
        </select>
      )}
    </div>
  );
}
