// The dictation discard control is a named close button on both composer rows.
// It carries its address only when the composer is the product one; a dev
// gallery copy renders without ids.
// First, and bare: React DOM must load after the happy-dom window exists.
// The composer mounts in the DOM harness: server rendering warns that Menu's
// layout effect does nothing there.
import { mount } from "../../helpers/dom-harness.js";
import { createElement as h, createRef, type ReactElement } from "react";
import { test } from "tap";
import { ChatInputArea } from "../../../src/components/chat/InteractiveChat-composer/view.js";
import { MobileTextareaRow } from "../../../src/components/chat/InteractiveChat-mobile-row.js";
import { InputStoreProvider, type InputStore } from "../../../src/components/chat/input-store.js";
import type { ComposerRowProps } from "../../../src/components/chat/composer-row-props.js";

const noop = (): void => { /* a handler the test never calls */ };
const store: InputStore = { get: () => "", set: noop, subscribe: () => noop };

const rowProps: ComposerRowProps = {
  isTranscribing: true,
  transcription: {
    state: "recording", transcript: "", finalWords: null, start: noop,
    stop: () => Promise.resolve({ text: "", words: null }), submitSegment: () => true, cancel: noop,
  },
  targetBusy: false, handleSend: noop, handleCancelTranscription: noop, clearDraft: noop,
  onStopForEdit: noop, editStatus: null, onVoiceSegmentSend: noop,
};

async function render(element: ReactElement): Promise<string> {
  const view = await mount(h(InputStoreProvider, { value: store }, element));
  const html = view.container.innerHTML;
  await view.unmount();
  return html;
}

function desktop(includeControlIds: boolean): Promise<string> {
  return render(h(ChatInputArea, {
    ...rowProps, textareaRef: createRef<HTMLTextAreaElement>(), handleKeyDown: noop,
    onKeyboard: noop, onVoice: noop, voicePaused: false, onUnpause: noop, onAddFiles: noop, addFiles: () => Promise.resolve({ added: 0 }),
    onEnterCapture: noop, captureEnabled: false, narrationEnabled: false, includeControlIds,
  }));
}

function mobile(includeControlIds: boolean): Promise<string> {
  return render(h(MobileTextareaRow, { ...rowProps, includeControlIds }));
}

/** The ids on the buttons named "Discard dictation" (Esc stops and keeps, so it is not named here). */
function cancelButtonIds(html: string): Array<string | null> {
  return [...html.matchAll(/<button\b[^>]*aria-label="Discard dictation"[^>]*>/g)]
    .map((match) => /\bid="([^"]*)"/.exec(match[0])?.[1] ?? null);
}

void test("the desktop and mobile discard buttons are named and addressed", async (t) => {
  t.check(cancelButtonIds(await desktop(true)), ["bbx-composer-dictation-cancel"]);
  t.check(cancelButtonIds(await mobile(true)), ["bbx-composer-dictation-cancel-mobile"]);
});

void test("a gallery copy renders the discard buttons without ids", async (t) => {
  t.check(cancelButtonIds(await desktop(false)), [null]);
  t.check(cancelButtonIds(await mobile(false)), [null]);
});
