/**
 * The recipe as a table: a row for each ingredient, and to its right a box
 * for each operation, spanning the rows it acts on. Tapping a box marks it
 * done, with its ingredients; tapping an ingredient checks that one. Operations
 * that only continue the one above share a box, divided by a downward arrow.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { Ingredient, OperationInput, RecipeModel } from "../body-model.js";
import type { IngredientRow, OperationStatus } from "../cooking.js";
import { layoutTable, type Cell, type RunOperation } from "../operations.js";
import { PackageNote } from "./packages.js";
import { Amount, FractionText, PlainText, RestatedNote } from "./text.js";

/** Measures before paint in a browser; `bbx view check` renders without one, where a layout effect warns. */
const useMeasureEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Text sizes tried, in percent, largest first. */
const SIZES = [130, 125, 120, 115, 110, 105, 100, 95, 90, 85];

/** Height of the area the table scrolls in. */
function visibleHeight(from: HTMLElement): number {
  for (let el = from.parentElement; el !== null; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el.clientHeight;
  }
  return document.documentElement.clientHeight;
}

/**
 * Sets the largest text at which the whole table fits the visible area. When
 * none does, the smallest stays, which is the closest; the table then scrolls.
 */
function fitTable(frame: HTMLElement, table: HTMLElement): void {
  const height = visibleHeight(frame);
  SIZES.find((size) => {
    table.style.fontSize = `${String(size)}%`;
    return table.offsetWidth <= frame.clientWidth + 1 && table.offsetHeight <= height;
  });
}

function useFit(content: unknown): { frame: RefObject<HTMLDivElement>; table: RefObject<HTMLTableElement> } {
  const frame = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const fit = useCallback(() => {
    if (frame.current !== null && table.current !== null) fitTable(frame.current, table.current);
  }, []);
  useMeasureEffect(fit, [fit, content]);
  useMeasureEffect(() => {
    if (frame.current === null) return;
    let width = -1;
    const observer = new ResizeObserver(([entry]) => {
      // Its height changes with the text size this sets; only its width is news.
      if (entry === undefined || entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      fit();
    });
    observer.observe(frame.current);
    window.addEventListener("resize", fit);
    return () => { observer.disconnect(); window.removeEventListener("resize", fit); };
  }, [fit]);
  return { frame, table };
}

/** The ingredients that can be checked, and how. */
interface Checks {
  rows: ReadonlyMap<OperationInput, IngredientRow>;
  isRowChecked: (row: IngredientRow) => boolean;
  onCheck: (row: IngredientRow, checked: boolean) => void;
}

export function RecipeTable({ model, statuses, scale, onMark, ...checks }: Checks & {
  model: RecipeModel;
  statuses: ReadonlyMap<string, OperationStatus>;
  scale: number;
  onMark: (keys: readonly string[], done: boolean) => void;
}) {
  const layout = useMemo(() => layoutTable(model), [model]);
  const { frame, table } = useFit(`${String(scale)} ${String(layout.cells.length)}`);
  const used = new Set(layout.cells.flatMap((cell) => (cell.content.kind === "input" && cell.content.input.kind === "ref" ? [cell.content.input.id] : [])));
  const unused = model.ingredients.filter((i) => !i.inStep && (i.id === null || !used.has(i.id)));
  return (
    <>
      <div ref={frame} className="bbx-recipe-table-frame" role="region" aria-label="Recipe table" tabIndex={0}>
        <table ref={table} className="bbx-recipe-table">
          <tbody>
            {Array.from({ length: layout.rows }, (_row, row) => (
              <tr key={row}>
                {layout.cells.filter((cell) => cell.row === row).toSorted((a, b) => a.col - b.col).map((cell) => (
                  <TableCell key={cell.id} cell={cell} model={model} scale={scale} onMark={onMark} checks={checks} statuses={statuses}
                    status={cell.operation === null ? "waiting" : statuses.get(cell.operation) ?? "waiting"} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unused.length > 0 ? (
        <p className="text-sm mt-3">
          Not in the table:{" "}
          {unused.map((ingredient, i) => <span key={i}>{i > 0 ? "; " : null}<IngredientLine ingredient={ingredient} scale={scale} /></span>)}
        </p>
      ) : null}
    </>
  );
}

function IngredientLine({ ingredient, scale }: { ingredient: Ingredient; scale: number }) {
  return (
    <>
      <Amount amount={ingredient.amount} unit={ingredient.unit} scale={scale} isLoose={ingredient.loose} />
      {ingredient.amount === "" ? null : " "}<PackageNote name={ingredient.name} amount={ingredient.amount} unit={ingredient.unit} scale={scale} /><FractionText text={ingredient.name} /><RestatedNote text={ingredient.name} scale={scale} />
    </>
  );
}

function InputText({ input, model, scale }: { input: OperationInput; model: RecipeModel; scale: number }) {
  const unit = input.unit ?? "";
  if (input.kind === "text") {
    if (input.amount === undefined) return <PlainText text={input.text} scale={scale} />;
    return <><Amount amount={input.amount} unit={unit} scale={scale} isLoose={false} /> <PackageNote name={input.text} amount={input.amount} unit={unit} scale={scale} /><FractionText text={input.text} /></>;
  }
  const ingredient = model.ingredients.find((i) => i.id === input.id);
  const note = input.note === undefined ? null : <span className="bbx-recipe-note"> ({input.note})</span>;
  if (ingredient === undefined) {
    // A portion of an earlier result.
    const label = model.operations.find((op) => op.key === input.id)?.label ?? input.id;
    return (
      <>
        {input.amount === undefined ? null : <><Amount amount={input.amount} unit={unit} scale={scale} isLoose={false} /> </>}
        <span className="bbx-recipe-note">from “<FractionText text={label} />”</span>{note}
      </>
    );
  }
  if (input.amount === undefined && input.note === undefined) return <IngredientLine ingredient={ingredient} scale={scale} />;
  // Part of an ingredient: its own amount, or only the note, never the whole amount.
  const part = { ...ingredient, amount: input.amount ?? "", unit: input.unit ?? ingredient.unit };
  return <><IngredientLine ingredient={part} scale={scale} />{note}</>;
}

/** An input's row. One that is an ingredient is a button that checks it. */
function InputCell({ cell, input, model, scale, status, checks }: {
  cell: Cell;
  input: OperationInput;
  model: RecipeModel;
  scale: number;
  status: OperationStatus;
  checks: Checks;
}) {
  const span = { rowSpan: cell.rowSpan, colSpan: cell.colSpan };
  const text = <InputText input={input} model={model} scale={scale} />;
  const row = checks.rows.get(input);
  if (row === undefined) return <td {...span} data-status={status} className="bbx-recipe-input"><span className="bbx-recipe-input-text">{text}</span></td>;
  const checked = checks.isRowChecked(row);
  // Left out of an operation that is done: plain, not crossed out.
  const shown = checked ? "done" : status === "done" ? "waiting" : status;
  return (
    <td {...span} data-status={shown} className="bbx-recipe-input bbx-recipe-checkable">
      <button type="button" aria-pressed={checked} onClick={() => checks.onCheck(row, !checked)}>
        <span aria-hidden="true" className="bbx-recipe-check">{checked ? "✓" : "☐"}</span>
        <span className="bbx-recipe-input-text">{text}</span>
      </button>
    </td>
  );
}

/** One operation's button; its label is what is done, in the recipe's words. */
function OperationButton({ operation, scale, status, onMark }: {
  operation: RunOperation;
  scale: number;
  status: OperationStatus;
  onMark: (keys: readonly string[], done: boolean) => void;
}) {
  const isDone = status === "done";
  return (
    <button type="button" aria-pressed={isDone} onClick={() => onMark([operation.key], !isDone)}>
      <PlainText text={operation.label} scale={scale} />
    </button>
  );
}

/** The edge between two operations of a run: a line that points down the column. */
function DownEdge() {
  return (
    <svg className="bbx-recipe-down" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="0,0 50,10 100,0" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function TableCell({ cell, model, scale, status, statuses, onMark, checks }: {
  cell: Cell;
  model: RecipeModel;
  scale: number;
  status: OperationStatus;
  statuses: ReadonlyMap<string, OperationStatus>;
  onMark: (keys: readonly string[], done: boolean) => void;
  checks: Checks;
}) {
  const { content } = cell;
  const span = { rowSpan: cell.rowSpan, colSpan: cell.colSpan };
  if (content.kind === "gap") return <td {...span} data-status={status} className="bbx-recipe-gap" />;
  if (content.kind === "input") return <InputCell cell={cell} input={content.input} model={model} scale={scale} status={status} checks={checks} />;
  const [only, ...others] = content.operations;
  if (only !== undefined && others.length === 0) {
    return <td {...span} data-status={status} className="bbx-recipe-op"><OperationButton operation={only} scale={scale} status={status} onMark={onMark} /></td>;
  }
  return (
    <td {...span} className="bbx-recipe-op bbx-recipe-run">
      <ol>
        {content.operations.map((operation, i) => {
          const own = statuses.get(operation.key) ?? "waiting";
          return (
            <li key={operation.key} data-status={own}>
              {i > 0 ? <DownEdge /> : null}
              <OperationButton operation={operation} scale={scale} status={own} onMark={onMark} />
            </li>
          );
        })}
      </ol>
    </td>
  );
}
