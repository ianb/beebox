/**
 * Where the marks are in composition source text, for the editor's widgets
 * (`plan:composition-editor`, Track 5) and the server's bulk edits
 * (`plan:composition-copy-and-accept-all`). Markdoc decides whether the
 * tags are well formed, but gives inline tags line numbers only, so the
 * character offsets come from pairing the tag delimiters here. When the two
 * disagree, or a tag is unclosed or names an unknown kind, the text is
 * `malformed` and the editor shows it raw. Markdoc's parse does not run schema validation,
 * so an edit's shape (`editorialProblem`) is checked here too, and its
 * message is the scan's `problem`.
 */
import { parseMarkdown } from "../../markdoc-config/parse/core.js";
import { EDITORIAL_KINDS, editorialProblem, rawTagAttr, tagAttr } from "../tags.js";
import { compositionTagMatches, markLines } from "./text.js";

export type MarkKind = (typeof EDITORIAL_KINDS)[number] | "source";

export interface MarkRange {
  kind: MarkKind;
  /** The opening delimiter, `{% editorial … %}` or `{% source … %}`. */
  openFrom: number;
  openTo: number;
  /** The closing delimiter; equal to `openTo` for a self-closing tag. */
  closeFrom: number;
  closeTo: number;
  /** A `check`'s or `edit`'s reason, from its `note` attribute. */
  note: string | null;
  /** An `edit`'s replacement, unescaped; `null` for a cut (no `with`, or `with=""`) and other kinds. */
  with: string | null;
}

export interface Scan {
  marks: MarkRange[];
  malformed: boolean;
  /** Why an edit mark is wrong, when that is what made the text malformed. */
  problem?: string;
}


function markdocTagCount(text: string): number | null {
  let count = 0;
  for (const node of parseMarkdown(text).walk()) {
    if (node.type !== "tag" || (node.tag !== "editorial" && node.tag !== "source")) continue;
    if (node.errors.length > 0) return null;
    count += 1;
  }
  return count;
}

const MALFORMED: Scan = { marks: [], malformed: true };

interface Opener {
  name: string;
  kind: MarkKind;
  from: number;
  to: number;
  note: string | null;
  with: string | null;
}

function closed(opener: Opener, { closeFrom, closeTo }: { closeFrom: number; closeTo: number }): MarkRange {
  return { kind: opener.kind, openFrom: opener.from, openTo: opener.to, closeFrom, closeTo, note: opener.note, with: opener.with };
}

const QUOTED_VALUE = /"(?:[^"\\]|\\.)*"/g;

/** An opening tag's shape problem (`editorialProblem`), given the marks still open around it. */
function shapeProblem({ name, attrs, kind, selfClosing, open }: { name: string; attrs: string; kind: MarkKind; selfClosing: boolean; open: readonly Opener[] }): string | null {
  // A function call (`note=f(with="x")`) would hide an attribute from this reading of the tag.
  if (name === "editorial" && attrs.replaceAll(QUOTED_VALUE, '""').includes("(")) return "An editorial mark's attributes are quoted text";
  const replacement = rawTagAttr(attrs, "with");
  const insideEdit = open.some((o) => o.kind === "edit");
  if (name !== "editorial") return insideEdit ? editorialProblem({ kind: "edit", with: undefined, empty: false, nested: true }) : null;
  const nested = open.length > 0 && (kind === "edit" || insideEdit);
  return editorialProblem({ kind, with: replacement ?? undefined, empty: kind === "edit" && selfClosing, nested });
}

export function scanMarks(text: string): Scan {
  const marks: MarkRange[] = [];
  const open: Opener[] = [];
  // Tag syntax Markdoc leaves literal (a `process=false` fence) is text, not a mark.
  const tagLines = markLines(text);
  for (const match of compositionTagMatches(text)) {
    if (!tagLines.has(text.slice(0, match.index).split("\n").length - 1)) continue;
    const name = match.groups?.["name"] ?? "";
    const attrs = match.groups?.["attrs"] ?? "";
    const from = match.index;
    const to = from + match[0].length;
    if (match.groups?.["close"] !== undefined) {
      const opener = open.pop();
      if (opener?.name !== name) return MALFORMED;
      marks.push(closed(opener, { closeFrom: from, closeTo: to }));
      continue;
    }
    const kind: MarkKind | undefined = name === "source" ? "source" : EDITORIAL_KINDS.find((k) => k === tagAttr(attrs, "kind"));
    if (kind === undefined) return MALFORMED;
    const selfClosing = attrs.trimEnd().endsWith("/");
    const problem = shapeProblem({ name, attrs, kind, selfClosing, open });
    if (problem !== null) return { ...MALFORMED, problem };
    const replacement = tagAttr(attrs, "with");
    const mark: Opener = { name, kind, from, to, note: tagAttr(attrs, "note"), with: replacement === "" ? null : replacement };
    if (selfClosing) marks.push(closed(mark, { closeFrom: to, closeTo: to }));
    else open.push(mark);
  }
  if (open.length > 0 || markdocTagCount(text) !== marks.length) return MALFORMED;
  return { marks: marks.toSorted((a, b) => a.openFrom - b.openFrom), malformed: false };
}

/**
 * The range to delete when a whole mark (gap, note, joiner) is removed, so
 * the spacing left behind matches the rest of the text: a mark alone on its
 * lines takes one neighboring blank line with it (paragraphs stay one blank
 * line apart), and an inline mark after a space takes that space when a
 * space, a line end, or closing punctuation follows it.
 */
const CLOSING_PUNCTUATION = /^[!),.:;?\]]$/;

export function wholeMarkRange(text: string, { from, to }: { from: number; to: number }): { from: number; to: number } {
  const startsLine = from === 0 || text[from - 1] === "\n";
  const endsLine = to === text.length || text[to] === "\n";
  if (startsLine && endsLine) {
    if (text.startsWith("\n\n", to)) return { from, to: to + 2 };
    if (from >= 2 && text.startsWith("\n\n", from - 2)) return { from: from - 2, to };
    if (text[to] === "\n") return { from, to: to + 1 };
    return { from: Math.max(0, from - 1), to };
  }
  if (text[from - 1] === " " && (text[to] === " " || endsLine || CLOSING_PUNCTUATION.test(text[to] ?? ""))) return { from: from - 1, to };
  return { from, to };
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/**
 * A mark's words: between its delimiters, less the line breaks of a block
 * mark whose tags stand on their own lines.
 */
function markContent(text: string, mark: MarkRange): { from: number; to: number } {
  const lineStart = text.lastIndexOf("\n", mark.openFrom - 1) + 1;
  const lineEnd = text.indexOf("\n", mark.closeTo);
  const tagsAlone = text.slice(lineStart, mark.openFrom).trim() === "" && text.slice(mark.closeTo, lineEnd === -1 ? text.length : lineEnd).trim() === "";
  const block = tagsAlone && text[mark.openTo] === "\n" && text[mark.closeFrom - 1] === "\n" && mark.closeFrom > mark.openTo + 1;
  return { from: mark.openTo + (block ? 1 : 0), to: mark.closeFrom - (block ? 1 : 0) };
}

/** Marks whose words the person can accept as theirs: an agent joiner, or a check on their own words. */
const ACCEPTABLE: ReadonlySet<MarkKind> = new Set(["joiner", "check"]);


/** Wraps each line's words in the delimiters, leaving the line's edge whitespace outside the mark. */
function wrapLines(text: string, { open, close }: { open: string; close: string }): string {
  return text.split("\n").map((line) => {
    const words = line.trim();
    if (words === "") return line;
    const start = line.indexOf(words);
    return `${line.slice(0, start)}${open}${words}${close}${line.slice(start + words.length)}`;
  }).join("\n");
}

/**
 * The changes that accept the person's selection: the words of each joiner
 * or check it covers lose their mark and keep their text. A selection over
 * part of a mark splits it, so only the selected words leave the mark. An
 * empty selection inside a mark accepts the whole mark. Gaps, notes, and
 * source marks are left alone. What stays marked becomes one inline mark per
 * line, so a block mark split this way stays well formed. A cursor on a
 * joiner's edge counts as inside it, since its delimiters show nothing; a
 * check's "✓" and "⟩" show, so only its words count. A split that does not
 * come out clean (tags landing in inline code, nested marks) is refused:
 * no changes.
 */
export function acceptChanges(text: string, { marks, selection }: { marks: readonly MarkRange[]; selection: { from: number; to: number } }): TextChange[] {
  const changes: TextChange[] = [];
  const accepted: { from: number; to: number }[] = [];
  const cursor = selection.from === selection.to;
  let doneTo = -1;
  for (const mark of marks) {
    if (!ACCEPTABLE.has(mark.kind) || mark.closeTo === mark.closeFrom || mark.openFrom < doneTo) continue;
    const { from: contentFrom, to: contentTo } = markContent(text, mark);
    let from: number;
    let to: number;
    if (cursor) {
      const [inFrom, inTo] = mark.kind === "joiner" ? [mark.openFrom, mark.closeTo] : [mark.openTo, mark.closeFrom];
      if (selection.from < inFrom || selection.from > inTo) continue;
      [from, to] = [contentFrom, contentTo];
    } else {
      [from, to] = [Math.max(selection.from, contentFrom), Math.min(selection.to, contentTo)];
      if (from >= to) continue;
    }
    const delimiters = { open: text.slice(mark.openFrom, mark.openTo), close: text.slice(mark.closeFrom, mark.closeTo) };
    changes.push({ from: mark.openFrom, to: from, insert: wrapLines(text.slice(contentFrom, from), delimiters) });
    changes.push({ from: to, to: mark.closeTo, insert: wrapLines(text.slice(to, contentTo), delimiters) });
    accepted.push({ from, to });
    doneTo = mark.closeTo;
    if (cursor) break;
  }
  return changes.length === 0 || acceptedCleanly(text, { changes, accepted }) ? changes : [];
}

/** Whether, after the changes, the text is well formed and no accepted words sit inside a joiner or check. */
function acceptedCleanly(text: string, { changes, accepted }: { changes: TextChange[]; accepted: { from: number; to: number }[] }): boolean {
  const shift = (pos: number) => changes.reduce((sum, c) => (c.to <= pos ? sum + c.insert.length - (c.to - c.from) : sum), pos);
  const scan = scanMarks(applyChanges(text, changes));
  if (scan.malformed) return false;
  return accepted.every(({ from, to }) => {
    const [a, b] = [shift(from), shift(to)];
    return !scan.marks.some((m) => ACCEPTABLE.has(m.kind) && m.openTo < b && m.closeFrom > a);
  });
}

function applyChanges(text: string, changes: readonly TextChange[]): string {
  let out = text;
  for (const change of changes.toSorted((a, b) => b.from - a.from)) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
  return out;
}

/** What identifies a mark apart from where it is: compared before and after an edit is decided. */
function markIdentity(text: string, mark: MarkRange): string {
  return JSON.stringify([mark.kind, mark.note, mark.with, text.slice(mark.openTo, mark.closeFrom)]);
}

/**
 * The change that decides an edit mark: `apply` puts its `with` in place of
 * the mark and its words, or for a cut deletes them with their spacing
 * (`wholeMarkRange`); `keep` removes the tags and keeps the words. Refused
 * (no changes) unless the result is well formed and every other mark is
 * still there unchanged, so a `with` holding Markdown that hides text (an
 * HTML comment opener) cannot clear a mark the person has not decided.
 */
export function editChanges(text: string, { mark, marks, decision }: { mark: MarkRange; marks: readonly MarkRange[]; decision: "apply" | "keep" }): TextChange[] {
  if (mark.kind !== "edit") return [];
  const whole = { from: mark.openFrom, to: mark.closeTo };
  const content = markContent(text, mark);
  let change: TextChange;
  if (decision === "keep") change = { ...whole, insert: text.slice(content.from, content.to) };
  else if (mark.with === null) change = { ...wholeMarkRange(text, whole), insert: "" };
  else change = { ...whole, insert: mark.with };
  const next = applyChanges(text, [change]);
  const after = scanMarks(next);
  if (after.malformed) return [];
  const expected = marks.filter((m) => m.openFrom !== mark.openFrom).map((m) => markIdentity(text, m));
  const got = after.marks.map((m) => markIdentity(next, m));
  return expected.length === got.length && expected.every((id, i) => id === got[i]) ? [change] : [];
}

/**
 * Joiners and edits left with no words, which a deletion inside one leaves
 * behind: the ranges that remove them, with their spacing (`wholeMarkRange`).
 * Deleting all of an edit's words decides it.
 */
export function isEmptyWrap(text: string, mark: MarkRange): boolean {
  return (mark.kind === "joiner" || mark.kind === "edit") && text.slice(mark.openTo, mark.closeFrom).trim() === "";
}

export function emptyMarkRanges(text: string, marks: readonly MarkRange[]): { from: number; to: number }[] {
  return marks
    .filter((mark) => isEmptyWrap(text, mark))
    .map((mark) => wholeMarkRange(text, { from: mark.openFrom, to: mark.closeTo }));
}

/**
 * An edit with every tag it would delete without its partner kept in place,
 * so typing, a selection delete, or a cut never leaves an unpaired tag. A
 * tag deleted with its partner goes. Returns `null` when the edit removes
 * no tag alone. `changes` are sorted, non-overlapping, in `marks`' text.
 */
export function keepDelimiters(changes: readonly TextChange[], marks: readonly MarkRange[]): TextChange[] | null {
  const covered = (from: number, to: number) => changes.some((c) => c.from <= from && to <= c.to);
  const touched = (from: number, to: number) => changes.some((c) => c.from < to && from < c.to);
  const kept: { from: number; to: number }[] = [];
  for (const mark of marks) {
    const delimiters = mark.closeTo > mark.closeFrom ? [[mark.openFrom, mark.openTo], [mark.closeFrom, mark.closeTo]] as const : [[mark.openFrom, mark.openTo]] as const;
    if (delimiters.every(([from, to]) => covered(from, to))) continue;
    for (const [from, to] of delimiters) if (touched(from, to)) kept.push({ from, to });
  }
  if (kept.length === 0) return null;
  kept.sort((a, b) => a.from - b.from);
  const result: TextChange[] = [];
  for (const change of changes) {
    const pieces: { from: number; to: number }[] = [];
    let at = change.from;
    for (const k of kept) {
      if (k.to <= at || k.from >= change.to) continue;
      if (k.from > at) pieces.push({ from: at, to: k.from });
      at = Math.max(at, k.to);
    }
    if (at < change.to) pieces.push({ from: at, to: change.to });
    // Inserted text goes where the edit began, or just past a kept tag it began inside.
    const insertAt = kept.find((k) => k.from < change.from && change.from < k.to)?.to ?? change.from;
    const first = pieces[0];
    if (first !== undefined && first.from === insertAt) {
      result.push({ ...first, insert: change.insert }, ...pieces.slice(1).map((p) => ({ ...p, insert: "" })));
    } else {
      if (change.insert !== "") result.push({ from: insertAt, to: insertAt, insert: change.insert });
      result.push(...pieces.map((p) => ({ ...p, insert: "" })));
    }
  }
  return result;
}
