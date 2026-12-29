/**
 * Layout chrome for InteractiveChat split out of the main component so its
 * body stays focused on state + effects: the status-banner/attachment stack
 * above the composer and the composer section (desktop bar + mobile typing
 * row). Presentational — every interactive bit comes in as a prop.
 *
 * The chat header row is gone (plan:top-nav-ia Track C2): its title,
 * context chip, voice chip and `⋯` menu now live in the single app bar, fed
 * by `ChatBarChrome`. `ChatView` keeps a visually-hidden `h1` so the page
 * still has a heading.
 */

import { ComposerMaterial } from "../../ComposerMaterial";
import type { ReactNode, SyntheticEvent } from "react";
import { AttachmentPanel, FileAttachmentPanel, showsAsImageTile, type AttachmentItem, type FileAttachmentItem } from "./ChatAttachments";
import { SelectionPanel } from "./ChatSelections";
import { WaitingSendLine } from "./WaitingSendLine";
import { type SelectionItem } from "../../../../lib/selection/serialize";
import { getTTSClient } from "../../../../lib/audio/tts-client/client";
import { chatMute } from "../../../../lib/audio/chat-mute";
import { alarm } from "../../../../lib/audio/earcons";
import { SchedulePill } from "../../InteractiveChat-controls";
import { ChatInputArea } from "../../InteractiveChat-composer/view";
import { MobileTextareaRow } from "../../InteractiveChat-mobile-row";
import { CloseButton } from "../../../ui/CloseButton";
import type { ChatSchedule } from "@core/chat/schedules/core.js";
import { InlineAction } from "../../../ui/InlineAction";

export type { AttachmentItem, FileAttachmentItem };

/**
 * Chat's status bar shows one message at the severity it means for the
 * person, like the logging levels in code-style.md: `error` when their message
 * or recording was not handled and they must act (danger style), `warning`
 * when something degraded but the work went on (warning style). A transient
 * that recovered never reaches either. An error outranks a warning.
 */
export function ChatStatusBanners(props: {
  error: string | null | undefined;
  warning: string | null | undefined;
  onDismissError: () => void;
  activeSchedules: ChatSchedule[];
  onCancelSchedule: (label: string) => void;
}) {
  const { error, warning, onDismissError, activeSchedules, onCancelSchedule } = props;
  const message = error || warning;
  const tone = error
    ? { bar: "bg-danger-50 border-danger-light text-danger-dark" }
    // warm-800 text: warning-dark on warning-50 is 3.3:1, under AA for text-sm.
    : { bar: "bg-warning-50 border-warning-light text-warm-800" };
  return (
    <>
      {/* Error or warning display */}
      {message ? (
        <div className={`flex items-center gap-2 pl-4 pr-1 py-1 border-t text-sm ${tone.bar}`}>
          <span className="flex-1 min-w-0">{message}</span>
          <CloseButton id="bbx-chat-error-dismiss" size="sm" ink label={error ? "Dismiss error" : "Dismiss warning"} className="shrink-0" onClick={onDismissError} />
        </div>
      ) : null}

      {/* Queued-message indicator + stop controls now live in TargetStrip
          (plan:input-extraction chunk 3) — the target's own status
          row, rendered by InteractiveChat-view.tsx just after this. */}

      {/* Active schedules */}
      {activeSchedules.length > 0 ? (
        <div className="px-4 py-1.5 border-t border-warm-300 bg-warm-50 flex flex-wrap gap-1.5">
          {activeSchedules.map((s) => (
            <SchedulePill
              key={s.id}
              schedule={s}
              onCancel={() => onCancelSchedule(s.label)}
              onFired={() => {
                if (s.alarm) alarm.play();
                if (s.announce && !chatMute().get()) {
                  getTTSClient().speak(s.announce).catch(() => {});
                }
              }}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

/**
 * Dismissible notice for attachments dropped when a persisted emission was
 * restored — their `tmp/…` upload no longer exists (housekeeping sweeps
 * uploads after 7 days), so they're never restored silently-broken
 * (plan:input-extraction, chunk 4). Rendered in the composer
 * region, above the attachment panels, alongside `RecoveredDictation`.
 */
export function ExpiredAttachmentsNotice(props: { names: string[]; onDismiss: () => void }) {
  const { names, onDismiss } = props;
  if (names.length === 0) return null;
  return (
    <div className="mx-3 mb-2 px-3 py-1.5 bg-warm-100 border border-warm-300 rounded-lg text-warm-700 text-xs flex items-center justify-between gap-2">
      <span>
        {names.length} expired attachment{names.length === 1 ? "" : "s"} removed: {names.join(", ")}
      </span>
      <InlineAction material={false} id="bbx-chat-expired-attachments-dismiss" intent="subtle" onClick={onDismiss} className="shrink-0">
        dismiss
      </InlineAction>
    </div>
  );
}

export interface ComposerSectionProps {
  attachments: AttachmentItem[];
  pendingImageCount: number;
  fileAttachments: FileAttachmentItem[];
  selections: SelectionItem[];
  onRemoveAttachment: (id: number) => void;
  onRemoveFileAttachment: (id: number) => void;
  /** Re-run a failed file upload from the chip. */
  onRetryFileAttachment: (id: number) => void;
  onRemoveSelection: (id: number) => void;
  /** The hidden file input behind the Add menu's "Add files…" (`useFilePicker`). */
  fileInput: ReactNode;
  typingMode: boolean;
  typingLocked: boolean;
  setTypingMode: (v: boolean) => void;
  setTypingLocked: React.Dispatch<React.SetStateAction<boolean>>;
  isTranscribing: boolean;
  /** Interrupted-dictation recovery widget, rendered above the composer. */
  recoveredDictation: ReactNode;
  /** Dismissible notice for attachments dropped on emission restore (swept `tmp/…` uploads), or null when none. */
  expiredAttachmentsNotice: ReactNode;
  inputArea: ReactNode;
  mobileRow: ReactNode;
  includeControlIds?: boolean;
}

export function ChatComposerSection(props: ComposerSectionProps) {
  const {
    attachments, pendingImageCount, fileAttachments, selections, onRemoveAttachment, onRemoveFileAttachment, onRetryFileAttachment, onRemoveSelection,
    fileInput, typingMode, typingLocked, setTypingMode, setTypingLocked,
    isTranscribing, recoveredDictation, expiredAttachmentsNotice, inputArea, mobileRow, includeControlIds = true,
  } = props;
  return (
    <>
      {/* Recovery widget for an interrupted dictation (above all composer panels) */}
      {recoveredDictation}

      {/* Notice for attachments dropped on restore (swept before reload) */}
      {expiredAttachmentsNotice}

      {/* Image attachment panel: shows thumbnails above the composer */}
      <AttachmentPanel attachments={attachments} imageFiles={fileAttachments.filter(showsAsImageTile)} pendingCount={pendingImageCount} onRemove={onRemoveAttachment} onRemoveFile={onRemoveFileAttachment} />

      {/* Selection panel: pills for document text attached from the companion pane */}
      <SelectionPanel selections={selections} onRemove={onRemoveSelection} />

      {/* File attachment panel: chips for non-image uploads */}
      <FileAttachmentPanel attachments={fileAttachments.filter((file) => !showsAsImageTile(file))} onRemove={onRemoveFileAttachment} onRetry={onRetryFileAttachment} />

      <WaitingSendLine />

      {/* Hidden file input — opened by the "+" attach button. */}
      {fileInput}

      {/* Input area: single row on desktop, button bar on mobile (hidden on mobile when typing) */}
      {inputArea}

      {/* Mobile typing row: replaces button bar when typing/transcribing */}
      {(typingMode || isTranscribing) ? (
        <div className="bbx-composer-mobile-row sm:hidden relative bg-gradient-to-r from-warm-100 via-warm-100 to-warm-200 px-3 pb-2">
          {typingMode ? (
            <div className="absolute -top-10 right-3 flex gap-1 z-10">
              <button type="button"
                id={includeControlIds ? "bbx-composer-keyboard-lock" : undefined}
                onClick={() => setTypingLocked((v) => !v)}
                className={`p-1.5 rounded-full shadow-sm backdrop-blur-sm ${typingLocked ? "bg-primary text-white hover:bg-primary-dark" : "bg-warm-100/90 text-warm-600 hover:bg-warm-300"}`}
                aria-pressed={typingLocked}
                title={typingLocked ? "Unlock (close after send)" : "Lock open"}
              >
                {typingLocked ? (
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />
                  </svg>
                )}
              </button>
              <CloseButton
                id={includeControlIds ? "bbx-composer-keyboard-close" : undefined}
                onClick={() => { setTypingMode(false); setTypingLocked(false); }}
                label="Close keyboard"
                size="sm"
                // A pill like its lock sibling: the pair floats over the theme's desk.
                onDark
              />
            </div>
          ) : null}
          {mobileRow}
        </div>
      ) : null}
    </>
  );
}

export { ChatInputArea, MobileTextareaRow };

/**
 * Top-level frame that arranges the companion panel, the chat column
 * (heading, list, status banners, composer), and the floating debug-log
 * panel. Receives each region as a pre-built node so the parent keeps
 * ownership of the data wiring.
 */
export function ChatView(props: {
  ambientRegion?: ReactNode;
  selectionNotice?: ReactNode;
  failedRegion?: ReactNode;
  workspace: ReactNode;
  /** The chat's app-bar publications (`ChatBarChrome`) — portals, no visible DOM here. */
  barChrome: ReactNode;
  statusBanners: ReactNode;
  composerSection: ReactNode;
  debugLog: ReactNode;
  /**
   * A pointer, focus, or key event inside the chat pane (transcript, cards,
   * composer). The workspace uses it to cancel a pending arrival
   * (plan:landmark-arrival, Track D).
   */
  onPaneInteraction?: () => void;
}) {
  const { workspace, barChrome, statusBanners, composerSection, debugLog, onPaneInteraction } = props;
  // React bubbles portal events through the tree; the app-bar chips are
  // portals published from `barChrome`, so count only events inside this DOM.
  const interacted = (event: SyntheticEvent<HTMLDivElement>) => {
    if (event.target instanceof Node && event.currentTarget.contains(event.target)) onPaneInteraction?.();
  };
  return (
    <>
      <div className="bbx-conversation-desk h-full flex flex-col bg-gradient-to-b from-warm-50 to-warm-200 overflow-hidden"
        onPointerDownCapture={interacted} onFocusCapture={interacted} onKeyDownCapture={interacted}>
        {barChrome}
        {workspace}
        {/* Floating callouts are placed against this box, not the composer: a theme may clip the composer. */}
        <div className="relative w-full max-w-5xl mx-auto min-w-0"><ComposerMaterial className="flex flex-col">
          <div className="bbx-composer-notices">{props.selectionNotice}</div>
          {props.ambientRegion}
          {props.failedRegion}
          {statusBanners}
          {composerSection}
        </ComposerMaterial></div>
      </div>
      {debugLog}
    </>
  );
}
