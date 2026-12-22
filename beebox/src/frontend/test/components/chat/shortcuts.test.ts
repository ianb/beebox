/**
 * The chat's page-wide keys (shortcuts.ts): Ctrl+L adds a page
 * selection and focuses the composer; Enter with the mic on sends the spoken
 * message and keeps the mic on, without taking Enter from other controls or
 * from an open menu or dialog; Escape stops dictation unless an open layer
 * owns it.
 */
import { mount } from "../../helpers/dom-harness.js";
import { createElement as h, useRef } from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { SelectionCapture } from "../../../src/components/SelectionCapture.js";
import { isDictationStopEscape, useChatShortcuts } from "../../../src/components/chat/shortcuts.js";
import { pushEscapeLayer } from "../../../src/lib/escape-layers.js";
import type { TranscriptionState } from "../../../src/hooks/useRealtimeTranscription/hook.js";

interface Voice { isTranscribing: boolean; state: TranscriptionState; transcript: string; input: string; sendDisabledReason?: string }
/** What else is on the page: an open menu or dialog, and the phone typing row. */
interface Page { overlay?: "menu" | "dialog"; phoneRow?: boolean }

function setup(voice: Voice, page: Page) {
  const captured: string[] = [];
  const submits: boolean[] = [];
  const log = { captured, submits, ensured: 0 };
  function Harness() {
    const ensureComposerVisibleRef = useRef(() => { log.ensured += 1; });
    useChatShortcuts({
      enabled: true, ensureComposerVisibleRef, isTranscribing: voice.isTranscribing,
      transcription: { state: voice.state, transcript: voice.transcript, submitSegment: ({ closeMic }) => { log.submits.push(closeMic); return true; } },
      readInput: () => voice.input, sendDisabledReason: voice.sendDisabledReason,
    });
    return h("div", null,
      h(SelectionCapture, { source: null, onCapture: ({ text }: { text: string }) => { log.captured.push(text); }, children: h("p", { id: "page-text" }, "Quoted words") }),
      h("input", { id: "other-field" }),
      h("button", { id: "other-button", type: "button" }, "Other"),
      // The composer's mic button (VoiceToggleButton): `data-mic` marks it.
      h("button", { id: "bbx-composer-mic", type: "button", "data-mic": voice.isTranscribing ? "recording" : "idle" }, "Mic"),
      // Inline search results, mounted at rest (SearchResults.tsx): not an overlay.
      h("div", { role: "listbox", "aria-label": "Search results" }),
      page.overlay === "menu" ? h("div", { role: "menu", tabIndex: -1 }, h("button", { id: "menu-item", role: "menuitem", type: "button" }, "Item")) : null,
      page.overlay === "dialog" ? h("dialog", { open: true }, h("button", { id: "dialog-button", type: "button" }, "In dialog")) : null,
      h("textarea", { id: "bbx-composer-input", readOnly: voice.isTranscribing }),
      page.phoneRow === true ? h("textarea", { id: "bbx-composer-input-mobile" }) : null,
    );
  }
  return { log, Harness };
}

const IDLE: Voice = { isTranscribing: false, state: "idle", transcript: "", input: "" };
const DICTATING: Voice = { isTranscribing: true, state: "recording", transcript: "hello there", input: "" };

function key(target: Element, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

function el(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`#${id} missing`);
  return found;
}

/** happy-dom does no layout; offsetParent says whether a textarea shows (null under `display: none`). */
function setShown(id: string, shown: boolean): void {
  Object.defineProperty(el(id), "offsetParent", { configurable: true, get: () => (shown ? document.body : null) });
}

function selectText(node: Node): void {
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  if (selection === null) throw new Error("no selection");
  selection.removeAllRanges();
  selection.addRange(range);
}

void test("Ctrl+L adds the page selection to the message and focuses the composer", async (t) => {
  const { log, Harness } = setup(IDLE, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  setShown("bbx-composer-input", true);
  selectText(el("page-text"));
  const event = key(document.body, { key: "l", ctrlKey: true });
  t.check({ prevented: event.defaultPrevented, captured: log.captured, focused: document.activeElement?.id }, { prevented: true, captured: ["Quoted words"], focused: "bbx-composer-input" });
});

void test("Ctrl+L with no selection only focuses; Cmd+L and Ctrl+Shift+L pass through", async (t) => {
  const { log, Harness } = setup(IDLE, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  setShown("bbx-composer-input", true);
  window.getSelection()?.removeAllRanges();
  el("other-field").focus();
  const meta = key(el("other-field"), { key: "l", metaKey: true });
  const shifted = key(el("other-field"), { key: "L", ctrlKey: true, shiftKey: true });
  t.check({ meta: meta.defaultPrevented, shifted: shifted.defaultPrevented, focused: document.activeElement?.id }, { meta: false, shifted: false, focused: "other-field" });
  key(el("other-field"), { key: "l", ctrlKey: true });
  t.check({ captured: log.captured, focused: document.activeElement?.id }, { captured: [], focused: "bbx-composer-input" });
});

void test("Ctrl+L leaves an open dialog alone", async (t) => {
  const { log, Harness } = setup(IDLE, { overlay: "dialog" });
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  setShown("bbx-composer-input", true);
  el("dialog-button").focus();
  const event = key(el("dialog-button"), { key: "l", ctrlKey: true });
  t.check({ prevented: event.defaultPrevented, focused: document.activeElement?.id, ensured: log.ensured }, { prevented: false, focused: "dialog-button", ensured: 0 });
});

// On a phone the desktop row is `hidden sm:flex`: an open typing row takes
// the focus itself; a closed one is opened (useEnsureComposerVisible).
void test("Ctrl+L on a phone focuses an open typing row, else opens it", async (t) => {
  const open = setup(IDLE, { phoneRow: true });
  const view = await mount(h(open.Harness));
  setShown("bbx-composer-input", false);
  setShown("bbx-composer-input-mobile", true);
  key(document.body, { key: "l", ctrlKey: true });
  t.check({ focused: document.activeElement?.id, ensured: open.log.ensured }, { focused: "bbx-composer-input-mobile", ensured: 0 });
  await view.unmount();
  const closed = setup(IDLE, {});
  const closedView = await mount(h(closed.Harness));
  t.teardown(() => closedView.unmount());
  setShown("bbx-composer-input", false);
  key(document.body, { key: "l", ctrlKey: true });
  t.check(closed.log.ensured, 1);
});

void test("Enter with the mic on sends from the composer or the page and keeps the mic on", async (t) => {
  const { log, Harness } = setup(DICTATING, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  const fromComposer = key(el("bbx-composer-input"), { key: "Enter" });
  const fromBody = key(document.body, { key: "Enter" });
  t.check({ composer: fromComposer.defaultPrevented, body: fromBody.defaultPrevented, submits: log.submits }, { composer: true, body: true, submits: [false, false] });
});

void test("Enter with the mic on leaves other controls, IME composition and Shift+Enter alone", async (t) => {
  const { log, Harness } = setup(DICTATING, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  const field = key(el("other-field"), { key: "Enter" });
  const button = key(el("other-button"), { key: "Enter" });
  key(el("bbx-composer-input"), { key: "Enter", isComposing: true });
  key(el("bbx-composer-input"), { key: "Enter", shiftKey: true });
  t.check({ prevented: [field, button].map((e) => e.defaultPrevented), submits: log.submits }, { prevented: [false, false], submits: [] });
});

// A mouse-opened menu can leave focus on the composer (or, in Safari, the
// body); Enter then belongs to the menu, not the mic.
void test("Enter with the mic on sends nothing while a menu or dialog is open, wherever focus is", async (t) => {
  const submitted: boolean[][] = [];
  for (const overlay of ["menu", "dialog"] as const) {
    const { log, Harness } = setup(DICTATING, { overlay });
    const view = await mount(h(Harness));
    key(el("bbx-composer-input"), { key: "Enter" });
    key(document.body, { key: "Enter" });
    submitted.push(log.submits);
    await view.unmount();
  }
  t.check(submitted, [[], []]);
});

void test("Enter sends nothing when nothing was said, when sending is blocked, or when the mic is off", async (t) => {
  const cases: Voice[] = [
    { ...DICTATING, transcript: "  " },
    { ...DICTATING, sendDisabledReason: "Choose a conversation" },
    { ...IDLE, input: "typed" },
  ];
  const submitted: boolean[][] = [];
  for (const voice of cases) {
    const { log, Harness } = setup(voice, {});
    const view = await mount(h(Harness));
    key(document.body, { key: "Enter" });
    submitted.push(log.submits);
    await view.unmount();
  }
  t.check(submitted, [[], [], []]);
});

void test("Enter sends a segment recorded with live text paused, and prior composer text alone", async (t) => {
  const submitted: boolean[][] = [];
  for (const voice of [
    { ...DICTATING, state: "recordingLocal" as const, transcript: "" },
    { ...DICTATING, transcript: "", input: "earlier words" },
  ]) {
    const { log, Harness } = setup(voice, {});
    const view = await mount(h(Harness));
    key(document.body, { key: "Enter" });
    submitted.push(log.submits);
    await view.unmount();
  }
  t.check(submitted, [[false], [false]]);
});

// Clicking the mic to start leaves focus on it; Enter on a focused button
// would click it, which stops dictation. Preventing the keydown stops the click.
void test("Enter with the mic on sends from the focused mic button and keeps the mic on", async (t) => {
  const { log, Harness } = setup(DICTATING, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  el("bbx-composer-mic").focus();
  const event = key(el("bbx-composer-mic"), { key: "Enter" });
  t.check({ prevented: event.defaultPrevented, submits: log.submits }, { prevented: true, submits: [false] });
});

// Held Enter repeats the keydown; each repeat would click the focused mic.
void test("a held Enter on the mic sends once and never clicks it", async (t) => {
  const { log, Harness } = setup(DICTATING, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  el("bbx-composer-mic").focus();
  const first = key(el("bbx-composer-mic"), { key: "Enter" });
  const repeat = key(el("bbx-composer-mic"), { key: "Enter", repeat: true });
  t.check({ prevented: [first.defaultPrevented, repeat.defaultPrevented], submits: log.submits }, { prevented: [true, true], submits: [false] });
});

/**
 * Whether dictation's document listener would stop on this Escape, read as it
 * reaches the document. `before` runs on the target first (a control that
 * consumes the key).
 */
function escapeStops(target: HTMLElement, opts: { init?: KeyboardEventInit; before?: (event: KeyboardEvent) => void }): boolean {
  let stops: boolean | null = null;
  const onTarget = (e: KeyboardEvent) => opts.before?.(e);
  const onDocument = (e: KeyboardEvent) => { stops = isDictationStopEscape(e); };
  target.addEventListener("keydown", onTarget);
  document.addEventListener("keydown", onDocument);
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...opts.init }));
  target.removeEventListener("keydown", onTarget);
  document.removeEventListener("keydown", onDocument);
  if (stops === null) throw new Error("keydown did not reach the document");
  return stops;
}

void test("Escape stops dictation from the composer, the mic or the page", async (t) => {
  const { Harness } = setup(DICTATING, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  t.check(["bbx-composer-input", "bbx-composer-mic", "other-field"].map((id) => escapeStops(el(id), {})).concat(escapeStops(document.body, {})), [true, true, true, true]);
});

// The key that closes a menu or dialog is the overlay's alone: a layer opened
// earlier consumed it already; one opened later is still on the stack when the
// dictation listener runs; a role-based overlay is open in the DOM.
void test("Escape leaves dictation alone while an overlay owns it, and for a held key or IME", async (t) => {
  const menu = setup(DICTATING, { overlay: "menu" });
  const menuView = await mount(h(menu.Harness));
  const withMenu = escapeStops(el("menu-item"), {});
  await menuView.unmount();
  const { Harness } = setup(DICTATING, {});
  const view = await mount(h(Harness));
  t.teardown(() => view.unmount());
  const layer = pushEscapeLayer();
  const withLayer = escapeStops(el("bbx-composer-input"), {});
  layer.release();
  t.check({
    withMenu,
    withLayer,
    consumed: escapeStops(el("bbx-composer-input"), { before: (e) => e.preventDefault() }),
    repeat: escapeStops(el("bbx-composer-input"), { init: { repeat: true } }),
    composing: escapeStops(el("bbx-composer-input"), { init: { isComposing: true } }),
    afterRelease: escapeStops(el("bbx-composer-input"), {}),
  }, { withMenu: false, withLayer: false, consumed: false, repeat: false, composing: false, afterRelease: true });
});
