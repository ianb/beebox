/**
 * The recipe plugin's view for `recipe` cards. Two layouts share one state:
 * Steps, the card's body through the `Markdown` widget, and Table, its
 * operations as a grid (offered when it has any). A box activates it with a
 * stub at `src/views/recipe.tsx` that re-exports this component as its default
 * and declares `rendersCardTypes = ["recipe"]` with `dependencies` globs
 * covering `**\/*.recipe.card` and the cooking files.
 *
 * The card this view renders is the anchor card: the host sets `params.path`
 * to the card's own path and the stub's `dependencies` glob brings it into
 * `cards`. This module imports only `react`, `beebox/view-widgets`,
 * `@markdoc/markdoc` (through its siblings) and the plugin's own files, so it
 * can be bundled for a box.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { CardLink, Markdown, type ViewCard, type ViewProps } from "beebox/view-widgets";
import { readRecipe, type RecipeModel } from "./body-model.js";
import { beforeKey, COOKING_LIFETIME_MS, ingredientRows, isChecked, operationStatuses, stepMarks, type CookingChange, type OperationStatus } from "./cooking.js";
import { CookingSync, type CookingSnapshot } from "./view/cooking-sync.js";
import { hasRun, recipeProblems } from "./operations.js";
import { parseAmount, scaleYield } from "./quantity.js";
import { recipeTags } from "./tags.js";
import { BeforeYouStart, ProgressLine, type ProgressItem } from "./view/progress.js";
import { ScalePanel } from "./view/scale-panel.js";
import { RecipeTable } from "./view/table.js";
import { FractionText } from "./view/text.js";
import { makeRecipeComponents, RecipeContext, type RecipeState } from "./view/tags.js";
import "./view/recipe.css";

const components = makeRecipeComponents();

function RecipeView(props: ViewProps) {
  const card = props.cards.find((c) => c.path === props.params["path"]);
  if (card === undefined) {
    // `params.path` comes from the URL; a stale link can name a card the
    // dependencies glob no longer selects.
    return <div className="max-w-2xl mx-auto p-6"><p>This recipe card is not available.</p></div>;
  }
  return <RecipeCard key={card.path} card={card} {...props} />;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** The card's cooking file, followed and written through `CookingSync`. */
function useCooking({ card, files, readFile, writeFile }: ViewProps & { card: ViewCard }) {
  const [snapshot, setSnapshot] = useState<CookingSnapshot>({ cooking: null, unsaved: false });
  // eslint-disable-next-line react/hook-use-state -- one instance for the life of the card; it is never replaced
  const [sync] = useState(() => new CookingSync({ cardPath: card.path, files: { readFile, writeFile }, onChange: setSnapshot }));
  const listed = files.find((file) => file.path === sync.path);
  useEffect(() => {
    void sync.refresh(listed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `listed` is a new object on every fetch; its etag is what changes
  }, [sync, listed?.etag]);
  const at = snapshot.cooking?.at;
  useEffect(() => {
    if (at === undefined) return;
    const timer = setTimeout(() => sync.expire(), Date.parse(at) + COOKING_LIFETIME_MS + 1000 - Date.now());
    return () => clearTimeout(timer);
  }, [sync, at]);
  const change = useCallback((next: CookingChange) => { void sync.change(next); }, [sync]);
  return { ...snapshot, change };
}

/** Each step's status. A step is next when one of its operations is, or, without any, when every step before it is done. */
function stepStatuses(model: RecipeModel, { done, operations }: { done: ReadonlySet<string>; operations: ReadonlyMap<string, OperationStatus> }): Map<string, OperationStatus> {
  const statuses = new Map<string, OperationStatus>();
  let allDone = true;
  for (const step of model.steps) {
    const isDone = stepMarks(step).every((key) => done.has(key));
    const isReady = step.operations.length > 0 ? step.operations.some((key) => operations.get(key) === "ready") : allDone;
    statuses.set(step.key, isDone ? "done" : isReady ? "ready" : "waiting");
    allDone &&= isDone;
  }
  return statuses;
}

/** What the Steps layout highlights: nothing until something is done, because someone may only be reading. */
function highlights(model: RecipeModel, { done, operations, steps }: {
  done: ReadonlySet<string>;
  operations: ReadonlyMap<string, OperationStatus>;
  steps: ReadonlyMap<string, OperationStatus>;
}): Pick<RecipeState, "statuses" | "nextIngredients"> {
  if (done.size === 0) return { statuses: new Map(), nextIngredients: new Set() };
  const ready = model.operations.filter((op) => operations.get(op.key) === "ready");
  return {
    statuses: new Map([...operations, ...steps]),
    nextIngredients: new Set(ready.flatMap((op) => op.inputs.flatMap((input) => (input.kind === "ref" ? [input.id] : [])))),
  };
}

function RecipeCard(props: ViewProps & { card: ViewCard }) {
  const { card, viewHistory, params } = props;
  const { cooking, unsaved, change } = useCooking(props);
  const body = card.body ?? "";
  const model = useMemo(() => readRecipe(body), [body]);

  const frontmatter = card.frontmatter ?? {};
  const before = stringList(frontmatter["before-you-start"]);
  const coreIds = stringList(frontmatter["core-ingredients"]);
  const core = model.ingredients.filter((i) => i.id !== null && coreIds.includes(i.id) && parseAmount(i.amount) !== null);
  const problems = recipeProblems(model, []).filter((problem) => problem.severity === "error");
  const canTable = model.operations.length > 0 && problems.length === 0;
  const layout = canTable && (viewHistory.state["layout"] ?? params["layout"]) === "table" ? "table" : "steps";

  const scale = cooking?.scale ?? 1;
  const done = useMemo(() => new Set(cooking?.done), [cooking?.done]);
  const operations = useMemo(() => operationStatuses(model, done), [model, done]);
  const steps = useMemo(() => stepStatuses(model, { done, operations }), [model, done, operations]);
  const rows = useMemo(() => ingredientRows(model), [model]);
  const onMark = useCallback((keys: readonly string[], isDone: boolean) => {
    change({ kind: "mark", keys, done: isDone, rows: [...rows.values()].filter((row) => keys.includes(row.operation)) });
  }, [change, rows]);
  const hasMarks = done.size > 0 || Object.values(cooking?.ingredients ?? {}).some((checks) => Object.values(checks).includes(true));

  const work: ProgressItem[] = layout === "table"
    ? model.operations.map((op) => ({ name: op.label, status: operations.get(op.key) ?? "waiting" }))
    : model.steps.map((step) => ({ name: step.key.replace(/^step: /, ""), status: steps.get(step.key) ?? "waiting" }));
  const items: ProgressItem[] = [...before.map((name): ProgressItem => ({ name, status: done.has(beforeKey(name)) ? "done" : "ready" })), ...work];
  const state = useMemo((): RecipeState => ({ scale, steps: model.steps, onMark, ...highlights(model, { done, operations, steps }) }), [scale, model, onMark, done, operations, steps]);

  return (
    <div className={layout === "table" ? "bbx-recipe sm:p-4" : "bbx-recipe max-w-2xl mx-auto p-6"}>
      <div className="flex items-start justify-end gap-3 mb-2">
        {/* The card's own heading is above the table already; the height goes to the recipe. */}
        <h1 className={layout === "table" ? "sr-only" : "text-2xl font-bold flex-1"}>{typeof frontmatter["title"] === "string" ? frontmatter["title"] : "Untitled"}</h1>
        {canTable ? <LayoutSwitch layout={layout} onChange={(next) => viewHistory.replaceState({ ...viewHistory.state, layout: next })} /> : null}
      </div>
      {layout === "steps" ? <RecipeDetails frontmatter={frontmatter} /> : null}
      {layout === "table" ? <TableYield model={model} scale={scale} /> : null}
      <BeforeYouStart items={before} done={done} onMark={onMark} />
      <ScalePanel scale={scale} by={cooking?.by ?? null} core={core} onScale={(next, by) => change({ kind: "scale", scale: next, by })} />
      <ProgressLine items={items} started={hasMarks} unsaved={unsaved} onStartOver={() => change({ kind: "start-over" })}
        hint={layout === "table" ? tableHint(model) : null} />
      {layout === "table" ? <RecipeTable model={model} statuses={operations} scale={scale} onMark={onMark}
        rows={rows} isRowChecked={(row) => isChecked(cooking, row)} onCheck={(row, checked) => change({ kind: "check", row, checked })} /> : (
        <RecipeContext.Provider value={state}>
          <div className="bbx-recipe-body">
            <Markdown trusted card={card} tags={recipeTags} components={components}>{body}</Markdown>
          </div>
        </RecipeContext.Provider>
      )}
      {problems.length > 0 ? (
        <div className="text-sm mt-4" role="note">
          <p>The table is not available until this is fixed:</p>
          <ul className="list-disc pl-5">{problems.map((problem) => <li key={problem.message}>{problem.message}</li>)}</ul>
        </div>
      ) : null}
    </div>
  );
}

/** How to use the table, until something is marked. */
function tableHint(model: RecipeModel): string {
  const down = hasRun(model) ? ", and down where a box points down" : "";
  return `Read left to right${down}. Tap an ingredient or a box when it is done; what comes next is highlighted. Steps has the full directions.`;
}

/** What the recipe makes, which Steps shows from the body. */
function TableYield({ model, scale }: { model: RecipeModel; scale: number }) {
  if (model.yields.length === 0) return null;
  const texts = model.yields.map(({ amount, text }) => {
    if (scale === 1) return text;
    return scaleYield({ text, amount, scale }) ?? `${text} (not scaled)`;
  });
  return <p className="text-sm text-card-soft mb-2"><FractionText text={texts.join(" · ")} /></p>;
}

function LayoutSwitch({ layout, onChange }: { layout: "steps" | "table"; onChange: (layout: "steps" | "table") => void }) {
  return (
    <div className="flex rounded-lg bg-card-tint p-1 text-sm" role="group" aria-label="Layout">
      {(["steps", "table"] as const).map((name) => (
        <button key={name} type="button" aria-pressed={layout === name} onClick={() => onChange(name)}
          className={`px-3 py-1 rounded ${layout === name ? "bg-card-sheet text-card-ink shadow-sm" : "text-card-ink"}`}>
          {name === "steps" ? "Steps" : "Table"}
        </button>
      ))}
    </div>
  );
}

function RecipeDetails({ frontmatter }: { frontmatter: Record<string, unknown> }) {
  const description = typeof frontmatter["description"] === "string" ? frontmatter["description"] : undefined;
  const sources = recipeSources(frontmatter["sources"]);
  const tags = stringList(frontmatter["tags"]);
  return (
    <>
      {description !== undefined ? (
        <p className="text-card-soft mb-4">{description}</p>
      ) : null}

      {sources.length > 0 ? (
        <p className="text-sm text-card-soft mb-4">
          Source:{" "}
          {sources.map((source, i) => (
            <span key={i}>
              {i > 0 ? ", " : null}
              <SourceLink source={source} />
              {source.note === null ? null : ` (${source.note})`}
            </span>
          ))}
        </p>
      ) : null}

      {tags.length > 0 ? (
        <div className="flex gap-1 mb-4 flex-wrap">
          {tags.map((tag) => (
            <span key={tag} className="text-xs px-2 py-0.5 bg-card-tint text-card-soft rounded">
              {tag}
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}

interface RecipeSource {
  /** The entry's label; null shows the ref's card title or the URL. */
  label: string | null;
  /** An http(s) URL: opens in a new tab. */
  href: string | null;
  /** An in-box ref (relative to the card, `attach/…`, or box-absolute): opens in the app. */
  ref: string | null;
  note: string | null;
}

const WEB_URL = /^https?:\/\//i;

/**
 * Each usable `sources` entry. A `ref` that is a web URL links like an `href`;
 * an in-box `ref` goes to `CardLink`, which resolves it against the card.
 */
function recipeSources(value: unknown): RecipeSource[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown): RecipeSource[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const str = (key: string): string | null => {
      const field: unknown = Reflect.get(entry, key);
      return typeof field === "string" && field.trim() !== "" ? field : null;
    };
    const rawRef = str("ref");
    const webRef = rawRef !== null && WEB_URL.test(rawRef) ? rawRef : null;
    const source = { label: str("label"), href: str("href") ?? webRef, ref: webRef === null ? rawRef : null, note: str("note") };
    return source.label === null && source.href === null && source.ref === null ? [] : [source];
  });
}

function SourceLink({ source }: { source: RecipeSource }) {
  if (source.ref !== null) return <CardLink cardRef={source.ref}>{source.label ?? undefined}</CardLink>;
  if (source.href !== null && WEB_URL.test(source.href)) {
    return <a href={source.href} target="_blank" rel="noreferrer" className="underline">{source.label ?? source.href}</a>;
  }
  return source.label ?? source.href;
}

/** Named alias for the box stub to re-export beside the default. */
export const recipeView = RecipeView;

export default RecipeView;
