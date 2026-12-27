/**
 * The operation table: what is wrong with a recipe's operations, and where
 * each ingredient and operation goes in the grid. Ingredients are rows;
 * operations are columns to their right, each covering the rows it acts on.
 * Operations that only continue the one before share its column.
 */
import type { Ingredient, Operation, OperationInput, RecipeModel } from "./body-model.js";
import { comparable, parseAmount } from "./quantity.js";

export interface RecipeProblem { severity: "error" | "warning"; message: string }

function isPortion(input: OperationInput): boolean {
  return input.kind === "ref" && (input.amount !== undefined || input.note !== undefined);
}

/** Keys of the operations whose results `op` takes, whole or in part. */
export function operationInputs(model: RecipeModel, op: Operation): string[] {
  const keys = new Set(model.operations.map((other) => other.key));
  return op.inputs.flatMap((input) => (input.kind === "ref" && keys.has(input.id) ? [input.id] : []));
}

/** The operation an input takes whole, not a portion of it. */
function wholeResult(byKey: ReadonlyMap<string, Operation>, input: OperationInput): Operation | undefined {
  return input.kind === "ref" && !isPortion(input) ? byKey.get(input.id) : undefined;
}

/** The operation `op` only continues: its one input is that operation's whole result. */
function continues(byKey: ReadonlyMap<string, Operation>, op: Operation): Operation | undefined {
  const [only, ...others] = op.inputs;
  return only === undefined || others.length > 0 ? undefined : wholeResult(byKey, only);
}

/** Whether the table has a column that is read downward. */
export function hasRun(model: RecipeModel): boolean {
  const byKey = new Map(model.operations.map((op) => [op.key, op]));
  return model.operations.some((op) => continues(byKey, op) !== undefined);
}

/** Operations that wait, through their inputs, for themselves. */
function circular(model: RecipeModel): string[] {
  const byKey = new Map(model.operations.map((op) => [op.key, op]));
  const settled = new Set<string>();
  const found: string[] = [];
  const visit = (key: string, path: ReadonlySet<string>): void => {
    if (path.has(key)) { found.push(key); return; }
    const op = byKey.get(key);
    if (op === undefined || settled.has(key)) return;
    for (const input of operationInputs(model, op)) visit(input, new Set([...path, key]));
    settled.add(key);
  };
  for (const op of model.operations) visit(op.key, new Set());
  return [...new Set(found)];
}

function repeated(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, i) => values.indexOf(value) !== i))];
}

function inputProblems(op: Operation, known: ReadonlySet<string>): string[] {
  const name = `Operation "${op.label}"`;
  return [
    ...(op.step === null ? [`${name} is outside a step; write {% op %} inside {% step %}`] : []),
    ...(op.nested ? [`${name} is inside another operation; end the first one before it`] : []),
    ...op.malformed.map((raw) => `${name}: ${raw} is not an input; use an id, {id, amount, unit, note} or {text, amount, unit}`),
    ...op.inputs.flatMap((input) =>
      input.kind === "ref" && !known.has(input.id)
        ? [`${name} takes "${input.id}", which is not the id of an ingredient or an operation`]
        : []),
  ];
}

/** Whether the portions taken of `whole` add up to more than there is; false when any cannot be compared. */
function isOverdrawn(whole: Ingredient, portions: readonly OperationInput[]): boolean {
  const total = comparable(whole.amount, whole.unit);
  if (total === null) return false;
  let taken = 0;
  for (const portion of portions) {
    if (portion.amount === undefined) continue;
    const part = comparable(portion.amount, portion.unit ?? whole.unit);
    if (part === null || part.kind !== total.kind) return false;
    taken += part.value;
  }
  return taken > total.value * 1.02;
}

/** Steps are told apart by line, so two on one line would share a mark. */
function crowdedSteps(model: RecipeModel): RecipeProblem[] {
  const lines = repeated(model.steps.map((step) => String(step.line)));
  return lines.map(() => ({ severity: "warning", message: "Two steps run together; leave a blank line between them, or marking one marks the other" }));
}

function usageProblems(model: RecipeModel): RecipeProblem[] {
  const uses = new Map<string, OperationInput[]>();
  for (const input of model.operations.flatMap((op) => op.inputs)) {
    if (input.kind === "ref") uses.set(input.id, [...(uses.get(input.id) ?? []), input]);
  }
  const shared = [...uses].filter(([, inputs]) => inputs.length > 1 && !inputs.every(isPortion));
  const overdrawn = model.ingredients.filter((i) => i.id !== null && isOverdrawn(i, uses.get(i.id) ?? []));
  const unused = model.ingredients.filter((i) => i.id !== null && !uses.has(i.id));
  return [
    ...shared.map(([id]): RecipeProblem => ({
      severity: "error",
      message: `"${id}" is used more than once; give each use a portion, such as {id: "${id}", amount: "1", unit: "Tbsp"} or {id: "${id}", note: "the rest"}`,
    })),
    ...overdrawn.map((i): RecipeProblem => ({
      severity: "warning",
      message: `The portions of "${i.id ?? ""}" add up to more than the ${i.amount} ${i.unit}`.trimEnd() + " listed",
    })),
    ...unused.map((i): RecipeProblem => ({ severity: "warning", message: `Ingredient "${i.id ?? ""}" is in no operation` })),
  ];
}

function coreProblems(model: RecipeModel, core: readonly string[]): string[] {
  return core.flatMap((id) => {
    const found = model.ingredients.find((i) => i.id === id);
    if (found === undefined) return [`core-ingredients names "${id}", which is not an ingredient id`];
    return parseAmount(found.amount) === null ? [`core-ingredients names "${id}", whose amount "${found.amount}" is not a single number`] : [];
  });
}

/** What is wrong with a recipe's operations and core ingredients. A recipe with neither has no problems here. */
export function recipeProblems(model: RecipeModel, core: readonly string[]): RecipeProblem[] {
  const { operations, ingredients } = model;
  const crowded = crowdedSteps(model);
  if (operations.length === 0 && core.length === 0) return crowded;
  const ids = ingredients.flatMap((i) => (i.id === null ? [] : [i.id]));
  const keys = operations.map((op) => op.key);
  const errors = [
    ...repeated(ids).map((id) => `Two ingredients have the id "${id}"`),
    ...coreProblems(model, core),
  ];
  if (operations.length === 0) return [...errors.map((message): RecipeProblem => ({ severity: "error", message })), ...crowded];
  const known = new Set([...ids, ...keys]);
  errors.push(
    ...(keys.includes("") ? ["An operation has no label; write {% op do=\"mix\" %}"] : []),
    ...repeated(keys.filter((key) => key !== "")).map((key) => `Two operations are called "${key}"; give one an id`),
    ...keys.filter((key) => ids.includes(key)).map((key) => `"${key}" is both an ingredient id and an operation; give the operation another id`),
    ...operations.flatMap((op) => inputProblems(op, known)),
    ...circular(model).map((key) => `Operation "${key}" waits for its own result`),
  );
  return [...errors.map((message): RecipeProblem => ({ severity: "error", message })), ...crowded, ...usageProblems(model)];
}

/** An operation as the table shows it. */
export interface RunOperation { key: string; label: string }

/** A cell of the grid. Columns count from 0, the ingredients. */
export interface Cell {
  id: string;
  row: number;
  rowSpan: number;
  col: number;
  colSpan: number;
  /** The operation this cell feeds, or (`gap`) waits for, or (`run`) starts with; null after a dish is finished. */
  operation: string | null;
  content: { kind: "input"; input: OperationInput } | { kind: "run"; operations: RunOperation[] } | { kind: "gap" };
}

export interface TableLayout { rows: number; cols: number; cells: Cell[] }

/**
 * Places every input and operation. Rows follow the operations from each
 * finished dish back to its ingredients, so an operation always covers
 * adjacent rows; dishes follow each other in the order they are written. An
 * operation stands as far left as its inputs allow, and gaps fill the columns
 * where a result waits. An operation whose only input is another's whole
 * result stands in that one's column, below it: together they are a run. A portion of a result is a row of its own, because
 * the result itself is somewhere else in the table.
 *
 * Requires a model `recipeProblems` finds no error in.
 */
export function layoutTable(model: RecipeModel): TableLayout {
  const byKey = new Map(model.operations.map((op) => [op.key, op]));
  /** A result taken whole is laid out as part of its consumer. */
  const whole = (input: OperationInput): Operation | undefined => wholeResult(byKey, input);
  /** The run that ends with `last`, first operation first. */
  const runTo = (last: Operation): { head: Operation; run: Operation[] } => {
    let head = last;
    const run = [last];
    for (let before = continues(byKey, head); before !== undefined; before = continues(byKey, head)) {
      head = before;
      run.unshift(before);
    }
    return { head, run };
  };
  /** The column of an input's result: 0 for an ingredient, else how many runs lead to it. */
  const depths = new Map<string, number>();
  const depth = (input: OperationInput): number => {
    const op = whole(input);
    if (op === undefined) return 0;
    const known = depths.get(op.key);
    if (known !== undefined) return known;
    const found = 1 + Math.max(0, ...runTo(op).head.inputs.map(depth));
    depths.set(op.key, found);
    return found;
  };
  const taken = new Set(model.operations.flatMap((op) => op.inputs.flatMap((input) => whole(input)?.key ?? [])));
  const dishes = model.operations.filter((op) => !taken.has(op.key));
  const cols = 1 + Math.max(0, ...dishes.map((op) => depth({ kind: "ref", id: op.key })));

  const cells: Cell[] = [];
  let rows = 0;
  const gap = (at: { row: number; end: number; col: number; until: number }, operation: string | null): void => {
    if (at.until <= at.col) return;
    // Neighbors waiting over the same columns for the same operation share a gap.
    const above = cells.find((c) => c.content.kind === "gap" && c.operation === operation && c.col === at.col && c.row + c.rowSpan === at.row);
    if (above !== undefined) {
      above.rowSpan += at.end - at.row;
      return;
    }
    cells.push({ id: `gap ${String(at.row)} ${String(at.col)}`, row: at.row, rowSpan: at.end - at.row, col: at.col, colSpan: at.until - at.col, operation, content: { kind: "gap" } });
  };
  const place = (last: Operation): void => {
    const { head, run } = runTo(last);
    const first = rows;
    const col = depth({ kind: "ref", id: last.key });
    for (const input of head.inputs) {
      const row = rows;
      const source = whole(input);
      if (source === undefined) {
        cells.push({ id: `row ${String(row)}`, row, rowSpan: 1, col: 0, colSpan: 1, operation: head.key, content: { kind: "input", input } });
        rows += 1;
      } else {
        place(source);
      }
      gap({ row, end: rows, col: depth(input) + 1, until: col }, head.key);
    }
    if (head.inputs.length === 0) {
      rows += 1;
      gap({ row: first, end: rows, col: 0, until: col }, head.key);
    }
    cells.push({
      id: `op ${head.key}`, row: first, rowSpan: rows - first, col, colSpan: 1, operation: head.key,
      content: { kind: "run", operations: run.map(({ key, label }) => ({ key, label })) },
    });
  };
  for (const dish of dishes) {
    const row = rows;
    place(dish);
    gap({ row, end: rows, col: depth({ kind: "ref", id: dish.key }) + 1, until: cols }, null);
  }
  return { rows, cols, cells };
}
