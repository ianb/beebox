/**
 * The recipe as a table: a row for each ingredient, and to its right a box
 * for each operation, spanning the rows it acts on. Tapping a box marks it
 * done.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { Ingredient, OperationInput, RecipeModel } from "../body-model.js";
import type { OperationStatus } from "../cooking.js";
import { layoutTable, type Cell } from "../operations.js";
import { Amount, FractionText, PlainText } from "./text.js";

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
 * Sets the largest text at which the whole table fits the visible area; when
 * none does, the largest that fits its width. Below 85% the table scrolls
 * sideways instead.
 */
function fitTable(frame: HTMLElement, table: HTMLElement): void {
  const height = visibleHeight(frame);
  const at = (size: number): { wide: boolean; tall: boolean } => {
    table.style.fontSize = `${String(size)}%`;
    return { wide: table.offsetWidth > frame.clientWidth + 1, tall: table.offsetHeight > height };
  };
  const whole = SIZES.find((size) => { const { wide, tall } = at(size); return !wide && !tall; });
  if (whole !== undefined) return;
  // The table is taller than the screen at every size, so read it at 100% or less.
  if (SIZES.filter((size) => size <= 100).some((size) => !at(size).wide)) return;
  at(85);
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

export function RecipeTable({ model, statuses, scale, onMark }: {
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
                  <TableCell key={cell.id} cell={cell} model={model} scale={scale} onMark={onMark}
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
      {ingredient.amount === "" ? null : " "}<FractionText text={ingredient.name} />
    </>
  );
}

function InputText({ input, model, scale }: { input: OperationInput; model: RecipeModel; scale: number }) {
  const unit = input.unit ?? "";
  if (input.kind === "text") {
    if (input.amount === undefined) return <PlainText text={input.text} scale={scale} />;
    return <><Amount amount={input.amount} unit={unit} scale={scale} isLoose={false} /> <FractionText text={input.text} /></>;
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

function TableCell({ cell, model, scale, status, onMark }: {
  cell: Cell;
  model: RecipeModel;
  scale: number;
  status: OperationStatus;
  onMark: (keys: readonly string[], done: boolean) => void;
}) {
  const { content, operation } = cell;
  const span = { rowSpan: cell.rowSpan, colSpan: cell.colSpan, "data-status": status };
  if (content.kind === "gap") return <td {...span} className="bbx-recipe-gap" />;
  if (content.kind === "input") return <td {...span} className="bbx-recipe-input"><InputText input={content.input} model={model} scale={scale} /></td>;
  const isDone = status === "done";
  return (
    <td {...span} className="bbx-recipe-op">
      <button type="button" aria-pressed={isDone} onClick={() => { if (operation !== null) onMark([operation], !isDone); }}>
        <PlainText text={content.label} scale={scale} />
      </button>
    </td>
  );
}
