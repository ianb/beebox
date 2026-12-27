/**
 * Recipe-vocabulary tag components for the Steps layout.
 *
 * They are declared once, at module scope; what changes as someone cooks (the
 * scale, the marks) reaches them through `RecipeContext`, so a tap re-renders
 * the body in place.
 *
 * Components take `Record<string, unknown>` props because the `Markdown`
 * widget's `components` prop is typed that way; each reads its own attributes
 * through the small readers below.
 */

import { Children, createContext, useContext, type ReactNode } from "react";
import { CardLink } from "beebox/view-widgets";
import type { Step as RecipeStep } from "../body-model.js";
import { stepMarks, type OperationStatus } from "../cooking.js";
import { plainAmounts, scaleYield } from "../quantity.js";
import { PackageNote } from "./packages.js";
import { Amount, FractionText, legible, RestatedNote, wordsOf } from "./text.js";

export interface RecipeState {
  /** Current scale multiplier (1 = unscaled). */
  scale: number;
  steps: readonly RecipeStep[];
  /** Status by step key and by operation key; "ready" only once cooking has begun. */
  statuses: ReadonlyMap<string, OperationStatus>;
  /** Ingredients of the operations that are ready. */
  nextIngredients: ReadonlySet<string>;
  onMark: (keys: readonly string[], done: boolean) => void;
}

/** Provided by the recipe view. */
export const RecipeContext = createContext<RecipeState>({
  scale: 1, steps: [], statuses: new Map(), nextIngredients: new Set(), onMark: () => {},
});

/** A string prop, or `undefined` when absent or not a string. */
function strProp(props: Record<string, unknown>, key: string): string | undefined {
  const value = props[key];
  return typeof value === "string" ? value : undefined;
}

/** The children prop as renderable content. */
function childrenOf(props: Record<string, unknown>): ReactNode {
  // eslint-disable-next-line no-restricted-syntax -- Markdoc passes React children through the untyped props record
  return props["children"] as ReactNode;
}

function TagAmount({ from }: { from: Record<string, unknown> }) {
  const { scale } = useContext(RecipeContext);
  return <Amount amount={strProp(from, "amount") ?? ""} unit={strProp(from, "unit") ?? ""} scale={scale} isLoose={strProp(from, "round") === "loose"} />;
}

function hasAmount(props: Record<string, unknown>): boolean {
  return (strProp(props, "amount") ?? "") !== "";
}

/** An ingredient's own words, after its amount as a package. */
function IngredientName({ from }: { from: Record<string, unknown> }) {
  const { scale } = useContext(RecipeContext);
  const children = childrenOf(from);
  const name = wordsOf(children);
  return (
    <>
      <PackageNote name={name} amount={strProp(from, "amount") ?? ""} unit={strProp(from, "unit") ?? ""} scale={scale} />
      {legible(children)}<RestatedNote text={name} scale={scale} />
    </>
  );
}

function IngredientInline(props: Record<string, unknown>) {
  const { nextIngredients } = useContext(RecipeContext);
  const isNext = nextIngredients.has(strProp(props, "id") ?? "");
  return <span className="bbx-recipe-listed" data-status={isNext ? "ready" : undefined}>{hasAmount(props) ? <><TagAmount from={props} />{" "}</> : null}<IngredientName from={props} /></span>;
}

function IngredientBlock(props: Record<string, unknown>) {
  const { nextIngredients } = useContext(RecipeContext);
  const isNext = nextIngredients.has(strProp(props, "id") ?? "");
  return (
    <div className="bbx-recipe-listed flex gap-2 my-1" data-status={isNext ? "ready" : undefined}>
      <span className="min-w-[5rem] text-right shrink-0"><TagAmount from={props} /></span>
      <span><IngredientName from={props} /></span>
    </div>
  );
}

/** One step. Its number is the button that marks it done. */
function Step(props: Record<string, unknown>) {
  const { scale, steps, statuses, onMark } = useContext(RecipeContext);
  const index = steps.findIndex((s) => s.line === props["line"]);
  const step = steps[index];
  const status = step === undefined ? "waiting" : statuses.get(step.key) ?? "waiting";
  const plain = scale === 1 || step === undefined ? [] : plainAmounts(step.plainText);
  return (
    <div className="bbx-recipe-step" data-status={status}>
      {step === undefined ? null : (
        <button type="button" className="bbx-recipe-step-number" aria-pressed={status === "done"} aria-label={`Step ${String(index + 1)} done`}
          onClick={() => onMark(stepMarks(step), status !== "done")}>
          {status === "done" ? "✓" : `${String(index + 1)}.`}
        </button>
      )}
      <div className="bbx-recipe-step-text">
        {legible(childrenOf(props))}
        {plain.length > 0 ? <p className="bbx-recipe-aside">Not scaled in this step: <FractionText text={plain.join(", ")} /></p> : null}
      </div>
    </div>
  );
}

/** An operation's own words, in the step that describes it. */
function Operation(props: Record<string, unknown>) {
  const { statuses } = useContext(RecipeContext);
  return <span className="bbx-recipe-words" data-status={statuses.get(strProp(props, "mark") ?? "")}>{childrenOf(props)}</span>;
}

function RecipeYield(props: Record<string, unknown>) {
  const { scale } = useContext(RecipeContext);
  const amount = strProp(props, "amount") ?? "";
  const children = childrenOf(props);
  const words = Children.toArray(children);
  const text = words.every((word) => typeof word === "string") ? words.join("") : null;
  const scaled = scale === 1 || text === null ? null : scaleYield({ text, amount, scale });
  return (
    <div className="my-2 text-sm text-card-soft">
      <span className="font-medium uppercase tracking-wide text-xs mr-2">Yield</span>
      {scaled === null ? legible(children) : <FractionText text={scaled} />}
      {scaled === null && scale !== 1 ? <span className="bbx-recipe-aside"> (not scaled)</span> : null}
    </div>
  );
}

function Substitution(props: Record<string, unknown>) {
  const { scale } = useContext(RecipeContext);
  const forIngredient = strProp(props, "forIngredient");
  const plain = scale === 1 ? [] : plainAmounts(wordsOf(childrenOf(props)));
  return (
    <div className="my-2 border-l-2 border-warm-300 bg-warm-50/50 pl-3 py-1 text-sm">
      <span className="text-warm-500 text-xs uppercase tracking-wide font-medium">
        Substitution
      </span>
      {forIngredient !== undefined && forIngredient !== "" ? (
        <span className="text-warm-500 ml-1 text-xs italic">
          for {forIngredient}
        </span>
      ) : null}
      <div className="text-warm-700">{legible(childrenOf(props))}{plain.length > 0 ? <span className="bbx-recipe-aside"> (not scaled)</span> : null}</div>
    </div>
  );
}

function Subrecipe(props: Record<string, unknown>) {
  const refValue = strProp(props, "sourceRef") ?? "";
  const display = refValue === ""
    ? "(missing ref)"
    : refValue.split("/").pop()?.replace(/\.[^.]+\.card$/, "").replace(/[_-]+/g, " ") ?? refValue;
  return (
    <div className="my-3 border-l-2 border-info-300 bg-info-50/40 pl-3 py-2">
      <span className="text-info-700 hover:text-info-900 underline-offset-2 hover:underline font-medium text-sm">
        <CardLink cardRef={refValue}>→ {display}</CardLink>
      </span>
      <div className="text-warm-700 text-sm mt-1 [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
        {childrenOf(props)}
      </div>
    </div>
  );
}

function RecipeSection(props: Record<string, unknown>) {
  const name = strProp(props, "name");
  return (
    <section className="my-4">
      {name !== undefined && name !== "" ? (
        <h2 className="text-lg font-semibold text-warm-800 mb-2">{name}</h2>
      ) : null}
      {childrenOf(props)}
    </section>
  );
}

/** The components by the render names the recipe tags' transforms emit. */
export function makeRecipeComponents() {
  return {
    IngredientInline,
    IngredientBlock,
    Step,
    Operation,
    RecipeYield,
    Substitution,
    Subrecipe,
    RecipeSection,
  };
}
