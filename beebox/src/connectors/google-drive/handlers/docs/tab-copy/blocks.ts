// Turns validated scratch content into batchUpdate requests, back to front:
// every insertion lands at `at`, so the ranges computed for a block never shift
// when an earlier block is inserted afterwards.

import type {
  BulletPreset,
  DocsRequest,
  Paragraph,
  ParagraphStyle,
  Range,
  ScratchLists,
  StructuralElement,
  Table,
} from "./schema.js";

export interface BuildContext {
  lists: ScratchLists;
  tabId: string;
}

/** The scratch document does not match the Docs API shape the copier reads. */
export class InvalidScratchDocumentError extends Error {
  constructor(readonly detail: string) {
    super(`Scratch document does not have the expected shape: ${detail}`);
    this.name = "InvalidScratchDocumentError";
  }
}

/** A list paragraph names a list the scratch document's `lists` does not define. */
export class MissingScratchListError extends Error {
  constructor(readonly listId: string) {
    super(`Scratch document paragraph refers to list ${listId}, which its lists do not define`);
    this.name = "MissingScratchListError";
  }
}

const PARAGRAPH_STYLE_FIELDS = "namedStyleType,alignment,indentStart,indentEnd,indentFirstLine,spaceAbove,spaceBelow";

type Block = { kind: "table"; table: Table } | { kind: "paras"; paras: Paragraph[]; listId?: string };

function paragraphText(p: Paragraph): string {
  return (p.elements ?? []).map((e) => e.textRun?.content ?? "").join("");
}

/** Group contiguous same-list paragraphs; drop the empty paragraph before a table (insertTable adds its own). */
function toBlocks(content: StructuralElement[]): Block[] {
  const blocks: Block[] = [];
  for (const el of content) {
    if (el.table) {
      const prev = blocks[blocks.length - 1];
      if (prev?.kind === "paras" && prev.listId === undefined) {
        const lastPara = prev.paras[prev.paras.length - 1];
        if (lastPara && paragraphText(lastPara) === "\n") prev.paras.pop();
        if (prev.paras.length === 0) blocks.pop();
      }
      blocks.push({ kind: "table", table: el.table });
    } else if (el.paragraph) {
      const listId = el.paragraph.bullet?.listId;
      const prev = blocks[blocks.length - 1];
      if (listId !== undefined && prev?.kind === "paras" && prev.listId === listId) prev.paras.push(el.paragraph);
      else blocks.push(listId === undefined ? { kind: "paras", paras: [el.paragraph] } : { kind: "paras", paras: [el.paragraph], listId });
    }
  }
  return blocks;
}

function bulletPreset(lists: ScratchLists, listId: string): BulletPreset {
  const list = lists[listId];
  if (!list) throw new MissingScratchListError(listId);
  const level0 = list.listProperties?.nestingLevels[0] ?? {};
  if (level0.glyphType !== undefined && level0.glyphType !== "GLYPH_TYPE_UNSPECIFIED") return "NUMBERED_DECIMAL_ALPHA_ROMAN";
  if (level0.glyphSymbol !== undefined) return "BULLET_DISC_CIRCLE_SQUARE";
  return "BULLET_CHECKBOX";
}

function copiedParagraphStyle(source: ParagraphStyle | undefined): ParagraphStyle {
  const s = source ?? {};
  return {
    namedStyleType: s.namedStyleType ?? "NORMAL_TEXT",
    ...(s.alignment !== undefined && { alignment: s.alignment }),
    ...(s.indentStart !== undefined && { indentStart: s.indentStart }),
    ...(s.indentEnd !== undefined && { indentEnd: s.indentEnd }),
    ...(s.indentFirstLine !== undefined && { indentFirstLine: s.indentFirstLine }),
    ...(s.spaceAbove !== undefined && { spaceAbove: s.spaceAbove }),
    ...(s.spaceBelow !== undefined && { spaceBelow: s.spaceBelow }),
  };
}

function paragraphBlockRequests(ctx: BuildContext, opts: { block: Extract<Block, { kind: "paras" }>; at: number; mergeLast: boolean }): DocsRequest[] {
  const { block, at, mergeLast } = opts;
  const { tabId } = ctx;
  const range = (s: number, e: number): Range => ({ startIndex: at + s, endIndex: at + e, tabId });
  let text = "";
  const paraRanges: Array<{ start: number; end: number; paragraph: Paragraph }> = [];
  const runs: Array<{ start: number; end: number; run: NonNullable<NonNullable<Paragraph["elements"]>[number]["textRun"]> }> = [];
  for (const [i, paragraph] of block.paras.entries()) {
    const merged = mergeLast && i === block.paras.length - 1;
    const start = text.length;
    text += "\t".repeat(paragraph.bullet ? (paragraph.bullet.nestingLevel ?? 0) : 0);
    for (const element of paragraph.elements ?? []) {
      const run = element.textRun;
      if (!run) continue;
      const content = merged && run.content.endsWith("\n") ? run.content.slice(0, -1) : run.content;
      if (content.length > 0) runs.push({ start: text.length, end: text.length + content.length, run });
      text += content;
    }
    paraRanges.push({ start, end: text.length + (merged ? 1 : 0), paragraph });
  }
  const requests: DocsRequest[] = [];
  if (text.length > 0) requests.push({ insertText: { location: { index: at, tabId }, text } });
  // Bullets come off before the style is set: the other order wiped blockquote indents.
  requests.push({ deleteParagraphBullets: { range: range(0, Math.max(text.length, 1)) } });
  for (const { start, end, paragraph } of paraRanges) {
    requests.push({
      updateParagraphStyle: {
        range: range(start, Math.max(end, start + 1)),
        paragraphStyle: copiedParagraphStyle(paragraph.paragraphStyle),
        fields: PARAGRAPH_STYLE_FIELDS,
      },
    });
  }
  for (const { start, end, run } of runs) {
    requests.push({ updateTextStyle: { range: range(start, end), textStyle: run.textStyle ?? {}, fields: "*" } });
  }
  if (block.listId !== undefined) {
    requests.push({ createParagraphBullets: { range: range(0, Math.max(text.length, 1)), bulletPreset: bulletPreset(ctx.lists, block.listId) } });
  }
  return requests;
}

function tableRequests(ctx: BuildContext, opts: { table: Table; at: number }): DocsRequest[] {
  const { table, at } = opts;
  const { tabId } = ctx;
  const first: Range = { startIndex: at, endIndex: at + 1, tabId };
  const requests: DocsRequest[] = [
    { insertTable: { rows: table.rows, columns: table.columns, location: { index: at, tabId } } },
    // insertTable's own newline paragraph sits at `at`; later inserts split it and copy its style, so reset it.
    { deleteParagraphBullets: { range: first } },
    { updateParagraphStyle: { range: first, paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, fields: PARAGRAPH_STYLE_FIELDS } },
  ];
  // Measured live on an empty table inserted at `at`: table at at+1, first row at at+2,
  // a row spans 1 + 2 per cell, a cell starts at rowStart + 1 + 2j, its paragraph one later.
  const cells: Array<{ index: number; content: StructuralElement[] }> = [];
  let rowStart = at + 2;
  for (const row of table.tableRows) {
    for (const [j, cell] of row.tableCells.entries()) cells.push({ index: rowStart + 1 + 2 * j + 1, content: cell.content });
    rowStart += 1 + 2 * row.tableCells.length;
  }
  for (let i = cells.length - 1; i >= 0; i--) {
    const cell = cells[i];
    if (cell) requests.push(...buildContent(ctx, { content: cell.content, at: cell.index, mergeLast: true }));
  }
  return requests;
}

/** Requests that insert `content` at `at`. `mergeLast`: the last paragraph merges into an existing trailing newline. */
export function buildContent(ctx: BuildContext, opts: { content: StructuralElement[]; at: number; mergeLast: boolean }): DocsRequest[] {
  const blocks = toBlocks(opts.content);
  const requests: DocsRequest[] = [];
  for (let b = blocks.length - 1; b >= 0; b--) {
    const block = blocks[b];
    if (!block) continue;
    if (block.kind === "table") requests.push(...tableRequests(ctx, { table: block.table, at: opts.at }));
    else requests.push(...paragraphBlockRequests(ctx, { block, at: opts.at, mergeLast: opts.mergeLast && b === blocks.length - 1 }));
  }
  return requests;
}
