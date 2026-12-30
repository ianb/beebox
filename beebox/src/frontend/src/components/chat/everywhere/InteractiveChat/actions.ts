import { errorMessage } from "@shared/error-guards";
import type { EmissionDispatch } from "../../conversation/use-bound-emission/hook";
/**
 * Composer + session action handlers for InteractiveChat: building and
 * dispatching the wrapped send payload, paste/drop image intake, the
 * zoomed-view / time-passed attribute builders, load-older paging, the
 * process/session controls, the composer keydown shortcuts and the
 * page-wide chat keys (`shortcuts.ts`), and the
 * textarea focus/scroll effects. Bundled into one hook so the component
 * body stays focused on composition.
 */

import { useEffect, useCallback, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { getChatHistory, restartChatSubprocess, type SessionEntry } from "../../../../api";
import { composerAutofocus } from "../../../../lib/device-settings";
import { cardFillsWindow, fullScreenCardHasFocus } from "../../workspace/card-keyboard";
import { extractTransferFiles } from "../../../../lib/image-paste";
import { unlockAudioContext } from "../../../../lib/audio/context";
import { href, toSearch } from "../../../../lib/routing";
import { newMessageId } from "../../InteractiveChat-helpers";
import { toastError } from "../../../ui/toast-store";
import { useActivityRecorder } from "../../../../lib/activity/scope";
import type { ActivityReport, RecordOutcome } from "../../../../lib/activity/page-queue";
import { useTranscriptAutoscroll } from "../../../../hooks/useTranscriptAutoscroll";
import { submitTypedDraft } from "../../conversation/typed-submit";
import { toastRefusedSend, type SendWait, type WaitForUploads } from "../../conversation/send-wait";
import type { InputStore } from "../../input-store";
import type { EmissionStore } from "../../../../input/emission-store";
import { MAX_RETAINED_MESSAGES, type ChatEvent } from "../../../../machines/chat-types";
import { sendCardMessage, type CardPress, type CardSendOutcome } from "../../../openers/card-send";
import { isComposing } from "../../../../lib/ime";
import { useUndeliveredVerbs } from "./undelivered-verbs";
import { useChatShortcuts } from "../../shortcuts";

interface ChatActionsOpts {
  captureEmissionDispatch: () => EmissionDispatch;
  send: (event: ChatEvent) => void;
  sessionId: string | null;
  boxSlug: string | undefined;
  effectiveContextDir: string | null;
  messages: SessionEntry[];
  totalEntries: number;
  loadingOlder: boolean;
  setLoadingOlder: React.Dispatch<React.SetStateAction<boolean>>;
  inputStore: InputStore;
  /** Read at send-time via `.get()` — not a reactive prop, see module doc. */
  emissionStore: EmissionStore;
  resetAttachments: () => void;
  resetSelections: () => void;
  /** Composer file ingest — routing decides inline vs. upload (`file-routing.ts`). */
  addFiles: (files: File[]) => void;
  /** Resolves when no file attachment is still uploading; a send waits on it. */
  waitForUploads: WaitForUploads;
  /** Filled here with this hook's send, for the voice paths. */
  sendTypedRef: React.MutableRefObject<() => void>;
  /** The send that is waiting, if any. */
  sendWait: SendWait;
  onSend: () => void;
  isTranscribing: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  /** For Enter-while-dictating; see `shortcuts.ts`. */
  transcription: Parameters<typeof useChatShortcuts>[0]["transcription"];
  ensureComposerVisibleRef: React.MutableRefObject<() => void>;
  /** Off under the native composer, which owns its own input. */
  shortcutsEnabled: boolean;
  transcriptTick: string;
  typingMode: boolean;
  typingLocked: boolean;
  setTypingMode: React.Dispatch<React.SetStateAction<boolean>>;
  sendDisabledReason?: string;
}

export function useChatActions(opts: ChatActionsOpts) {
  const {
    send, sessionId, boxSlug, effectiveContextDir, messages, totalEntries, loadingOlder, setLoadingOlder,
    inputStore, emissionStore, resetAttachments, resetSelections, addFiles,
    onSend, isTranscribing, textareaRef, transcriptTick, typingMode, typingLocked, setTypingMode,
    sendWait, waitForUploads, sendTypedRef, captureEmissionDispatch, sendDisabledReason, transcription, ensureComposerVisibleRef, shortcutsEnabled,
  } = opts;
  const navigate = useNavigate();

  const runSend = useCallback(async (): Promise<void> => {
    // One send waits at a time, and the composer says so (`conversation/send-wait.ts`).
    if (sendWait.get() !== null) return;
    if (sendDisabledReason !== undefined) return;
    // Point-in-time read, not a subscription — attachments aren't reactive
    // props here (see module doc); this only runs on an actual send click.
    const pre = emissionStore.get();
    if (!inputStore.get().trim() && pre.images.length === 0 && pre.files.length === 0 && pre.selections.length === 0) return;
    unlockAudioContext();

    await submitTypedDraft({
      emissionStore, capture: captureEmissionDispatch, awaitUploads: () => waitForUploads(),
      onCommitted: () => {
        onSend();
        resetAttachments();
        resetSelections();
        inputStore.set("");
        if (typingMode && !typingLocked) setTypingMode(false);
      },
      onReceipt: (receipt) => { void receipt.catch((error: unknown) => toastError("Message kept for recovery", { cause: error })); },
    });
  }, [inputStore, emissionStore, captureEmissionDispatch, typingMode, typingLocked, onSend, resetAttachments, resetSelections, setTypingMode, sendWait, waitForUploads, sendDisabledReason]);

  /**
   * The send every caller uses. Void-returning: sending now waits on in-flight
   * uploads, but a click handler, a key handler and a composer prop all have
   * nothing to resume on, and `runSend` reports its own failures with a toast.
   */
  const handleSend = useCallback(() => { void runSend().catch((error: unknown) => { toastRefusedSend("Message kept for recovery", error); }); }, [runSend]);

  useEffect(() => { sendTypedRef.current = handleSend; });

  // A card button's press or an opener (plan:card-action-buttons): its own
  // words, marked with its card, dispatched as a fresh typed emission. The
  // composer is not read or cleared, so a half-typed draft stays put.
  const handleSendFromCard = useCallback(
    (press: CardPress): Promise<CardSendOutcome> => sendCardMessage(
      { disabledReason: sendDisabledReason, capture: captureEmissionDispatch, notify: (message) => toastError(message) },
      press,
    ),
    [sendDisabledReason, captureEmissionDispatch],
  );

  // A card's log button (Track G): refused while the chat cannot send, so a
  // press mid-switch does not land in the conversation still on screen.
  const recordActivity = useActivityRecorder();
  const handleLogFromCard = useCallback(
    (report: ActivityReport): Promise<RecordOutcome | "no-chat"> =>
      sendDisabledReason !== undefined ? Promise.resolve("no-chat") : recordActivity(report),
    [sendDisabledReason, recordActivity],
  );

  // Paste and drop take WHATEVER files came with the event, not just images:
  // routing (`file-routing.ts`) gives a non-image the upload representation, so
  // filtering here would silently discard a dropped PDF instead of attaching it.
  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = extractTransferFiles(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    void addFiles(files);
  }, [addFiles]);

  const handleDrop = useCallback((e: React.DragEvent<HTMLTextAreaElement>) => {
    const files = extractTransferFiles(e.dataTransfer);
    if (files.length === 0) return;
    e.preventDefault();
    void addFiles(files);
  }, [addFiles]);

  const handleInterrupt = useCallback(() => {
    send({ type: "INTERRUPT" });
  }, [send]);

  const handleNewSession = useCallback(() => {
    const search: { session: string; contextDir?: string } = { session: "new" };
    // Propagate the binding even when it's the empty-string root binding,
    // so a fresh chat from a root-bound session stays root-bound rather
    // than becoming an unbound legacy chat.
    if (effectiveContextDir !== null) search.contextDir = effectiveContextDir;
    // navigate()'s promise only rejects on a superseded/redirected
    // navigation (not a user-facing failure) -- fire-and-forget.
    void navigate({
      to: href(`/${boxSlug}/chat`),
      search: toSearch(search),
    });
  }, [navigate, boxSlug, effectiveContextDir]);

  const handleStopProcess = useCallback(() => {
    send({ type: "INTERRUPT" });
  }, [send]);

  const handleRestartProcess = useCallback(() => {
    if (!sessionId) return;
    // User-initiated action (policy rule 5): surface a failed restart to the
    // user, not just the console -- a silent no-op used to leave them thinking
    // the restart happened. The machine's `error` context is stream-specific
    // (gated to the "streaming" state), so the generic toast channel is the
    // right surface here.
    restartChatSubprocess({ sessionId }).catch((e: unknown) => {
      console.error(`[chat] restart process failed for session ${sessionId}:`, e);
      toastError("Couldn't restart the chat process", { cause: e });
    });
  }, [sessionId]);

  const handleCompactSession = useCallback(() => {
    // /compact must be the first characters of the text, with no wrapping —
    // the backend /send route detects leading-slash messages and skips
    // user-attr + pending-schedules injection.
    send({ type: "SEND", message: "/compact", messageId: newMessageId() });
  }, [send]);

  const handleLoadOlder = useCallback(() => {
    if (loadingOlder) return;
    if (!sessionId) return;
    // The tab keeps a bounded window (chat-types.ts MAX_RETAINED_MESSAGES), so
    // once it is full a further page would be discarded by the machine's
    // prepend reducer. Stop fetching rather than spending a round trip on
    // entries that can't be retained. The header hides at the same threshold,
    // so a user only reaches this guard by racing the last click.
    if (messages.length >= MAX_RETAINED_MESSAGES) return;
    setLoadingOlder(true);
    // One bounded page per click, walking backwards from the current window.
    // `totalEntries` is exact (the server counts every entry even though it
    // retains only the window), and a 40-entry page is far under the server's
    // hard retention ceiling, so every older entry stays reachable — the
    // affordance can't offer more than it can fetch.
    const currentCount = messages.length;
    const olderCount = totalEntries - currentCount;
    const chunkSize = Math.min(olderCount, 40);
    // Fetch a window ending just before current messages
    const offset = Math.max(0, olderCount - chunkSize);
    const limit = olderCount - offset;
    getChatHistory({ sessionId, slice: { mode: "page", offset, limit } })
      .then((result) => {
        send({ type: "PREPEND_MESSAGES", messages: result.entries });
      })
      .catch((e: unknown) => {
        // User-initiated action (policy rule 5): the user clicked "load older"
        // and is waiting on it -- surface the failure, don't just log.
        console.error(`[chat] load-older history fetch failed: ${errorMessage(e)}`);
        toastError("Failed to load earlier messages", { cause: e });
      })
      .finally(() => setLoadingOlder(false));
  }, [loadingOlder, messages.length, totalEntries, send, sessionId, setLoadingOlder]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (isTranscribing) {
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !isComposing(e.nativeEvent)) {
        e.preventDefault();
        handleSend();
      }
      if (e.key === "j" && e.ctrlKey) {
        e.preventDefault();
        const ta = textareaRef.current;
        if (ta) {
          const { selectionStart, selectionEnd, value } = ta;
          const newValue = value.slice(0, selectionStart) + "\n" + value.slice(selectionEnd);
          inputStore.set(newValue);
          requestAnimationFrame(() => {
            ta.selectionStart = ta.selectionEnd = selectionStart + 1;
          });
        }
      }
    },
    [handleSend, isTranscribing, textareaRef, inputStore]
  );

  useTextareaFocus({ isTranscribing, typingMode, textareaRef, transcriptTick });
  useChatShortcuts({ enabled: shortcutsEnabled, ensureComposerVisibleRef, isTranscribing, transcription, readInput: inputStore.get, sendDisabledReason });
  const undeliveredVerbs = useUndeliveredVerbs({ captureEmissionDispatch, send, sessionId });

  return {
    handleSend, handleSendFromCard, handleLogFromCard, handlePaste, handleDrop,
    handleInterrupt, handleNewSession, handleStopProcess, handleRestartProcess,
    handleCompactSession, handleLoadOlder, handleKeyDown, undeliveredVerbs,
  };
}

/**
 * Keep the composer textarea focused when it's visible (Safari needs a short
 * delay after the element appears for the keyboard to open) and scroll it to
 * the bottom as the live transcript streams in.
 *
 * With `composerAutofocus` off, only opening the keyboard row focuses it: the
 * end of dictation is not a person asking to type.
 */
function useTextareaFocus(opts: {
  isTranscribing: boolean;
  typingMode: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  transcriptTick: string;
}) {
  const { isTranscribing, typingMode, textareaRef, transcriptTick } = opts;

  const wasTypingRef = useRef(false);
  const mountedRef = useRef(false);

  // On mobile (< sm), the textarea is only visible in typing mode or while transcribing.
  useEffect(() => {
    const opened = typingMode && !wasTypingRef.current;
    wasTypingRef.current = typingMode;
    // A page that opens on a full-screen card leaves the keyboard to the card,
    // and the end of dictation does not take it from one.
    const auto = composerAutofocus.get() === "on" && !(mountedRef.current ? fullScreenCardHasFocus() : cardFillsWindow());
    mountedRef.current = true;
    if (auto && !isTranscribing && textareaRef.current) {
      // Only focus if the textarea is actually visible (not hidden by mobile bar)
      if (textareaRef.current.offsetParent !== null) {
        textareaRef.current.focus();
      }
    }
    if (opened || (auto && typingMode)) {
      setTimeout(() => {
        const ta = textareaRef.current;
        if (ta !== null) ta.focus();
      }, 100);
    }
  }, [isTranscribing, typingMode, textareaRef]);

  useTranscriptAutoscroll({ isTranscribing, textareaRef, transcriptTick });
}
