/** Reading a recipe's table layout in tests: as text, and for squares covered twice or never. */
import type { Cell, TableLayout } from "../../../src/plugins/recipe/operations.js";

function covering(layout: TableLayout, { row, col }: { row: number; col: number }): Cell[] {
  return layout.cells.filter((c) => row >= c.row && row < c.row + c.rowSpan && col >= c.col && col < c.col + c.colSpan);
}

function label(cell: Cell | undefined): string {
  if (cell === undefined) return "?";
  if (cell.content.kind === "gap") return "·";
  if (cell.content.kind === "run") return cell.content.operations.map((op) => op.label).join(" > ");
  const { input } = cell.content;
  if (input.kind === "text") return input.text;
  const portion = input.note ?? input.amount;
  return portion === undefined ? input.id : `${input.id} (${portion})`;
}

/** One line per row, one label per column; `·` is a gap, `>` leads down a column. */
export function drawTable(layout: TableLayout): string {
  return Array.from({ length: layout.rows }, (_r, row) =>
    Array.from({ length: layout.cols }, (_c, col) => label(covering(layout, { row, col })[0])).join(" | ")).join("\n");
}

/** Squares of the grid that no cell covers, or that more than one does. */
export function tilingFaults(layout: TableLayout): string[] {
  return Array.from({ length: layout.rows * layout.cols }, (_s, i) => ({ row: Math.floor(i / layout.cols), col: i % layout.cols }))
    .flatMap((at) => {
      const count = covering(layout, at).length;
      return count === 1 ? [] : [`row ${String(at.row)}, column ${String(at.col)}: ${String(count)} cells`];
    });
}
