/**
 * The marks as widgets in the compose editor (`plan:composition-editor`,
 * Track 5). Gap and note marks are agent placeholders: each becomes one
 * atomic widget with "×" (remove the tag and its words). Joiner, check, and
 * source marks wrap words: only their delimiters become small atomic widgets
 * and the words stay editable. A joiner's words are the agent's, underlined
 * dotted; a joiner left with no words goes away. Check's "✓" and source's
 * "×" remove the delimiters and keep the text. `acceptSelection` accepts
 * joiner and check words at the selection (`acceptChanges`). An edit's
 * words are struck through and stay editable; its closing delimiter shows
 * the replacement with ✓ (make the change) and ✗ (keep the words)
 * (`plan:composition-suggested-edits`). Malformed text gets no widgets.
 */
import { EditorSelection, EditorState, Facet, Prec, StateField, Transaction, type Extension, type Range, type RangeSet } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import { el, widgetButton } from "./dom";
import { acceptChanges, editChanges, emptyMarkRanges, isEmptyWrap, keepDelimiters, scanMarks, wholeMarkRange, type MarkKind, type MarkRange, type Scan } from "@shared/composition/marks/scan";

const WHOLE: ReadonlySet<MarkKind> = new Set(["gap", "note"]);

function deleteWhole(view: EditorView, range: { from: number; to: number }): void {
  view.dispatch({ changes: wholeMarkRange(view.state.doc.toString(), range), userEvent: "delete.mark" });
}

function removeWhole(view: EditorView, mark: MarkRange): void {
  deleteWhole(view, { from: mark.openFrom, to: mark.closeTo });
}

function unwrap(view: EditorView, mark: MarkRange): void {
  view.dispatch({
    changes: [{ from: mark.openFrom, to: mark.openTo }, { from: mark.closeFrom, to: mark.closeTo }],
    userEvent: "delete.mark",
  });
}

/** The mark whose widget starts where `dom` is now (its opener's, or its closer's); positions move as the text changes. */
function markAt(view: EditorView, { dom, opener }: { dom: HTMLElement; opener: boolean }): MarkRange | undefined {
  const pos = view.posAtDOM(dom);
  return view.state.field(marksField).scan.marks.find((mark) => (opener ? mark.openFrom === pos : mark.closeFrom === pos && mark.closeTo > mark.closeFrom));
}

/** Where a refused edit decision is reported: the editor shows it under its bar. */
export const refusalReporter = Facet.define<(message: string) => void>();

const EDIT_REFUSED = "That change would alter other marks, so it was not made. Edit the text by hand.";

/** Decide one edit mark: `apply` makes the suggested change; `keep` keeps the person's words. */
export function decideEdit(view: EditorView, { mark, decision }: { mark: MarkRange; decision: "apply" | "keep" }): boolean {
  const { scan } = view.state.field(marksField);
  if (scan.malformed) return false;
  const changes = editChanges(view.state.doc.toString(), { mark, marks: scan.marks, decision });
  if (changes.length === 0) {
    for (const report of view.state.facet(refusalReporter)) report(EDIT_REFUSED);
    return false;
  }
  view.dispatch({ changes, userEvent: "delete.mark" });
  return true;
}

class MarkWidget extends WidgetType {
  constructor(private readonly mark: { kind: MarkKind; content: string; note: string | null; with: string | null; opener: boolean }) {
    super();
  }

  eq(other: MarkWidget): boolean {
    const a = this.mark;
    const b = other.mark;
    return a.kind === b.kind && a.content === b.content && a.note === b.note && a.with === b.with && a.opener === b.opener;
  }

  toDOM(view: EditorView): HTMLElement {
    const { kind, content, note, opener } = this.mark;
    const act = (fn: (view: EditorView, mark: MarkRange) => void) => () => {
      const mark = markAt(view, { dom: wrap, opener });
      if (mark !== undefined) fn(view, mark);
    };
    let wrap: HTMLElement;
    if (kind === "edit" && !opener) {
      wrap = editCloser(this.mark, act);
    } else if (kind === "joiner" || kind === "edit") {
      wrap = el("span", { className: "", text: "" });
    } else if (kind === "gap" || kind === "note") {
      wrap = el("span", { className: "rounded bg-card-tint px-1 text-card-ink", text: "" });
      wrap.append(el("span", { className: "mr-1 text-xs font-medium text-card-soft", text: `${kind}:` }), content);
      wrap.append(widgetButton({ text: "×", label: `Remove ${kind}`, onClick: act(removeWhole) }));
    } else if (!opener) {
      wrap = el("span", { className: "text-xs text-card-soft", text: "⟩" });
    } else if (kind === "check") {
      wrap = el("span", { className: "text-xs text-card-soft", text: "" });
      wrap.append(widgetButton({ text: "✓", label: note === null ? "Accept" : `Accept (${note})`, onClick: act(unwrap) }));
    } else {
      wrap = el("span", { className: "text-xs text-card-soft", text: "source ⟨" });
      wrap.append(widgetButton({ text: "×", label: "Remove source mark", onClick: act(unwrap) }));
    }
    wrap.dataset["editorial"] = kind;
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** An edit's closing widget: the replacement (none for a cut), then ✓ and ✗. */
function editCloser({ note, with: replacement }: { note: string | null; with: string | null }, act: (fn: (view: EditorView, mark: MarkRange) => void) => () => void): HTMLElement {
  const why = note === null || note === "" ? "" : ` (${note})`;
  const wrap = el("span", { className: "text-card-soft", text: "" });
  if (replacement !== null) {
    const added = el("span", { className: "ml-1 rounded bg-card-tint px-1 text-card-pen underline decoration-card-pen underline-offset-4", text: replacement });
    if (note !== null && note !== "") added.title = note;
    wrap.append(added);
  }
  const change = replacement === null ? "Cut these words" : `Change to “${replacement}”`;
  wrap.append(
    widgetButton({ text: "✓", label: `${change}${why}`, onClick: act((view, mark) => decideEdit(view, { mark, decision: "apply" })) }),
    widgetButton({ text: "✗", label: `Keep your words${why}`, onClick: act((view, mark) => decideEdit(view, { mark, decision: "keep" })) }),
  );
  return wrap;
}

interface MarksValue {
  scan: Scan;
  decorations: DecorationSet;
  atomic: RangeSet<Decoration>;
}

function build(state: EditorState): MarksValue {
  const scan = scanMarks(state.doc.toString());
  const replaced: Range<Decoration>[] = [];
  const styled: Range<Decoration>[] = [];
  let hiddenTo = -1;
  for (const mark of scan.marks) {
    if (mark.openFrom < hiddenTo) continue;
    const content = state.sliceDoc(mark.openTo, mark.closeFrom);
    const widget = (opener: boolean) => Decoration.replace({ widget: new MarkWidget({ kind: mark.kind, content, note: mark.note, with: mark.with, opener }) });
    if (WHOLE.has(mark.kind)) {
      replaced.push(widget(true).range(mark.openFrom, mark.closeTo));
      hiddenTo = mark.closeTo;
      continue;
    }
    replaced.push(widget(true).range(mark.openFrom, mark.openTo));
    if (mark.closeTo > mark.closeFrom) replaced.push(widget(false).range(mark.closeFrom, mark.closeTo));
    if (mark.closeFrom <= mark.openTo) continue;
    if (mark.kind === "check") {
      const attributes = mark.note === null ? undefined : { title: mark.note };
      styled.push(Decoration.mark({ class: "underline decoration-wavy decoration-card-pen underline-offset-4", attributes }).range(mark.openTo, mark.closeFrom));
    } else if (mark.kind === "edit") {
      const attributes = mark.note === null ? undefined : { title: mark.note };
      styled.push(Decoration.mark({ class: "line-through decoration-card-soft text-card-soft", attributes }).range(mark.openTo, mark.closeFrom));
    } else if (mark.kind === "joiner") {
      styled.push(Decoration.mark({ class: "underline decoration-dotted decoration-card-soft underline-offset-4", attributes: { title: "agent's words" } }).range(mark.openTo, mark.closeFrom));
    }
  }
  const atomic = Decoration.set(replaced, true);
  return { scan, atomic, decorations: Decoration.set([...replaced, ...styled], true) };
}

const marksField = StateField.define<MarksValue>({
  create: build,
  update: (value, tr) => (tr.docChanged ? build(tr.state) : value),
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).atomic),
  ],
});

export function isMalformed(state: EditorState): boolean {
  return state.field(marksField).scan.malformed;
}

/** Why the text is malformed, when an edit mark's shape is the reason; else `null`. */
export function malformedProblem(state: EditorState): string | null {
  return state.field(marksField).scan.problem ?? null;
}

/** Whether the selection touches joiner or check words that `acceptSelection` would accept. */
export function canAccept(state: EditorState): boolean {
  const { scan } = state.field(marksField);
  return !scan.malformed && acceptChanges(state.doc.toString(), { marks: scan.marks, selection: state.selection.main }).length > 0;
}

/**
 * Accepts the joiner and check words at the main selection as the person's:
 * the selected words, or the whole mark around an empty selection.
 */
export function acceptSelection(view: EditorView): boolean {
  const { state } = view;
  const { scan } = state.field(marksField);
  if (scan.malformed) return false;
  const changes = state.changes(acceptChanges(state.doc.toString(), { marks: scan.marks, selection: state.selection.main }));
  if (changes.empty) return false;
  const { main } = state.selection;
  const selection = main.empty
    ? EditorSelection.cursor(changes.mapPos(main.head, -1))
    : EditorSelection.range(changes.mapPos(main.anchor, main.anchor < main.head ? 1 : -1), changes.mapPos(main.head, main.head < main.anchor ? 1 : -1));
  view.dispatch({ changes, selection, userEvent: "accept.mark" });
  return true;
}

/** An open mark (not `source`) in the editor: its place among the open marks, and the range Go to selects. */
export interface OpenMarkRange {
  kind: Exclude<MarkKind, "source">;
  index: number;
  from: number;
  to: number;
  /** The mark's words, whitespace collapsed. */
  words: string;
  /** A check's or edit's reason. */
  note: string | null;
  /** An edit's replacement; `null` for a cut and other kinds. */
  with: string | null;
}

/**
 * The open marks in text order. A gap or note is one widget, so its range is
 * the whole mark (typing replaces it); a joiner's or check's is its words.
 */
export function openMarkRanges(state: EditorState): OpenMarkRange[] {
  const { scan } = state.field(marksField);
  const out: OpenMarkRange[] = [];
  for (const mark of scan.marks) {
    if (mark.kind === "source") continue;
    const words = state.sliceDoc(mark.openTo, mark.closeFrom).replaceAll(/\s+/g, " ").trim();
    const [from, to] = WHOLE.has(mark.kind) ? [mark.openFrom, mark.closeTo] : [mark.openTo, mark.closeFrom];
    out.push({ kind: mark.kind, index: out.length, from, to, words, note: mark.note, with: mark.with });
  }
  return out;
}

/**
 * Select an open mark and scroll it into view. `false` (nothing selected)
 * when the mark at that index is not the one named: another kind or other
 * words, as when the agent added a mark before it since the person looked.
 */
export function selectOpenMark(view: EditorView, target: { index: number; kind: string; words: string }): boolean {
  const mark = openMarkRanges(view.state)[target.index];
  if (mark?.kind !== target.kind || mark.words !== target.words) return false;
  view.dispatch({ selection: EditorSelection.range(mark.from, mark.to), effects: EditorView.scrollIntoView(mark.from, { y: "center" }) });
  view.focus();
  return true;
}

/**
 * Decide the edit the "N marked" menu listed, if it is still the one at that
 * place: same words and replacement. `false` when it changed or the change
 * was refused.
 */
export function decideOpenEdit(view: EditorView, { target, decision }: { target: Pick<OpenMarkRange, "index" | "words" | "with">; decision: "apply" | "keep" }): boolean {
  const now = openMarkRanges(view.state)[target.index];
  if (now?.kind !== "edit" || now.words !== target.words || now.with !== target.with) return false;
  const mark = view.state.field(marksField).scan.marks.find((m) => m.openTo === now.from && m.kind === "edit");
  return mark !== undefined && decideEdit(view, { mark, decision });
}

/**
 * A deletion that empties a joiner or an edit removes its tags too. A mark
 * that was already empty before it (an edit around a lone space) stays:
 * this deletion did not decide it.
 */
const dropEmptyJoiners = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("delete") || tr.annotation(Transaction.remote) === true) return tr;
  const text = tr.newDoc.toString();
  const scan = scanMarks(text);
  if (scan.malformed) return tr;
  const before = tr.startState.field(marksField).scan;
  const startText = tr.startState.doc.toString();
  // Matched by opening tag: a removal range can reach past the tag for its spacing.
  const wasEmpty = new Set(before.malformed ? [] : before.marks.filter((m) => isEmptyWrap(startText, m)).map((m) => tr.changes.mapPos(m.openFrom)));
  const ranges = emptyMarkRanges(text, scan.marks.filter((m) => !wasEmpty.has(m.openFrom)));
  return ranges.length === 0 ? tr : [tr, { changes: ranges, sequential: true }];
});

/**
 * Typing over a selection, deleting one, cutting, word-delete, or a phone
 * keyboard's edit keeps any tag it would remove without its partner, so the
 * marks stay paired. Undo, remote merges, and the mark buttons pass through.
 */
const keepPairs = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(Transaction.remote) === true) return tr;
  if (!tr.isUserEvent("input") && !(tr.isUserEvent("delete") && !tr.isUserEvent("delete.mark"))) return tr;
  const { scan } = tr.startState.field(marksField);
  if (scan.malformed) return tr;
  const changes: { from: number; to: number; insert: string }[] = [];
  // eslint-disable-next-line max-params -- CodeMirror's iterChanges callback signature is fixed by the library.
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => changes.push({ from, to, insert: inserted.toString() }));
  const kept = keepDelimiters(changes, scan.marks);
  if (kept === null) return tr;
  const set = tr.startState.changes(kept);
  // A delete that only reached kept tags steps over them, as Backspace and Delete do.
  if (set.empty) {
    const [first] = changes;
    const last = changes.at(-1);
    if (first === undefined || last === undefined) return tr;
    return { selection: EditorSelection.cursor(tr.isUserEvent("delete.forward") ? last.to : first.from), scrollIntoView: true };
  }
  const last = kept.findLast((c) => c.insert !== "") ?? kept.at(-1);
  const selection = tr.newSelection.main.empty && last !== undefined ? EditorSelection.cursor(set.mapPos(last.to, 1)) : undefined;
  return { changes: set, selection, effects: tr.effects, scrollIntoView: tr.scrollIntoView, userEvent: tr.annotation(Transaction.userEvent) };
});

/**
 * Backspace and Delete next to a mark: a whole-mark widget is deleted as one
 * unit; a delimiter is stepped over, so it never breaks its pair.
 */
function deleteAcross(forward: boolean) {
  return (view: EditorView): boolean => {
    const { main } = view.state.selection;
    if (!main.empty) return false;
    const { atomic, scan } = view.state.field(marksField);
    let found: { from: number; to: number; whole: boolean } | null = null;
    for (const iter = atomic.iter(main.head - 1); iter.value !== null && iter.from <= main.head; iter.next()) {
      if ((forward ? iter.from : iter.to) !== main.head) continue;
      const { from, to } = iter;
      const mark = scan.marks.find((m) => m.openFrom === from);
      found = { from, to, whole: mark !== undefined && WHOLE.has(mark.kind) && mark.closeTo === to };
      break;
    }
    if (found === null) return false;
    if (found.whole) deleteWhole(view, found);
    else view.dispatch({ selection: EditorSelection.cursor(forward ? found.to : found.from) });
    return true;
  };
}

export function markWidgets(): Extension {
  return [
    marksField,
    dropEmptyJoiners,
    // Filters run last-registered first: pairs are kept before empty joiners drop.
    keepPairs,
    Prec.high(keymap.of([
      { key: "Backspace", run: deleteAcross(false) },
      { key: "Delete", run: deleteAcross(true) },
      { key: "Mod-Shift-Enter", run: acceptSelection },
    ])),
    EditorView.editorAttributes.compute([marksField], (state) => ({
      class: isMalformed(state) ? "border border-dashed border-card-danger" : "",
    })),
  ];
}
