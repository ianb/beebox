import { useSpeechRestoreSlot } from "../workspace/TranscriptFloatingControls";
/**
 * Shared message rendering components for chat UI.
 */

import { useMemo } from "react";
import { MaterialContext } from "../../ui/material";
import { Pre } from "../../ui/Pre";
import type { SessionEntry } from "../../../api";
import { hasAssistantSpeech, parseAllSpeechTags, splitSpeechParts, type SpeechSegment } from "../../../lib/audio/speech-parsing/parse";
import { countSpeech } from "../../../lib/audio/hidden-speech";
import { SpeechMenu } from "../SpeechMenu";
import { SpeechChunk } from "../SpeechChunk";
import { PersonaSpan } from "../PersonaSpan";
import { splitPersonaParts, type PersonaPart } from "@shared/persona-tags";
import { splitCalloutParts, type CalloutPart } from "../../../lib/structured-output-parsing";
import { CalloutBlock } from "../CalloutBlock";
import { ActivityGroup } from "./activity-rendering";
import { MarkdownContent, type OnZoomView } from "../markdown-rendering";
import type { SelfNoteInfo } from "../message-parsing";
import { groupIntoParts } from "../assistant-parts";
import { CardOpenedRow } from "./CardOpenedRow";
import type { SpeechSegmentState } from "../../../machines/speech-segment-states";

export interface ReplaySpeechOptions {
  messageId: string;
  segments: SpeechSegment[];
  fromIndex: number;
}

interface SpeechRunProps {
  text: string;
  indexOffset: number;
  activeIndex: number | null;
  segmentStates: Record<number, SpeechSegmentState>;
  segmentFailures: Record<number, string>;
  onZoomView?: OnZoomView;
}

/**
 * Render a run of assistant text, wrapping each `<speech>` chunk in a
 * SpeechChunk so it can show the now-playing highlight and an optional name
 * label. Non-spoken text renders as ordinary markdown. `indexOffset` makes
 * each chunk's index absolute across the whole message (groups may be split
 * by tool activity); `activeIndex` is the segment currently playing.
 * `persona` is set for the inside of a persona block: the block draws the
 * idle rule, and a named block's label stands for every chunk in it.
 */
function SpeechRun({
  text,
  indexOffset,
  activeIndex,
  segmentStates,
  segmentFailures,
  onZoomView,
  persona,
}: SpeechRunProps & { persona?: { name: string | undefined } }) {
  const parts = useMemo(() => splitSpeechParts(text), [text]);
  return (
    <>
      {parts.map((part, i) =>
        part.type === "text" ? (
          <MarkdownContent key={i} text={part.text} onZoomView={onZoomView} />
        ) : (
          <SpeechChunk
            key={i}
            name={persona?.name === undefined ? part.segment.name : undefined}
            inPersona={persona !== undefined}
            failureReason={segmentFailures[indexOffset + part.index]}
            state={
              segmentStates[indexOffset + part.index]
                ?? (activeIndex !== null && indexOffset + part.index === activeIndex
                  ? "playing"
                  : undefined)
            }
          >
            <MarkdownContent text={part.segment.displayText} onZoomView={onZoomView} />
          </SpeechChunk>
        )
      )}
    </>
  );
}

/**
 * Assistant prose with its persona blocks. Each `<persona>` span renders as a
 * PersonaSpan around its own speech and text; the speech offset continues from
 * the parts before it.
 */
function AssistantSpeechText({ text, indexOffset, ...rest }: SpeechRunProps) {
  const parts = useMemo(() => {
    const out: { part: PersonaPart; offset: number }[] = [];
    let offset = indexOffset;
    for (const part of splitPersonaParts(text)) {
      out.push({ part, offset });
      offset += countSpeech(part.text);
    }
    return out;
  }, [text, indexOffset]);
  return (
    <>
      {parts.map(({ part, offset }, i) =>
        part.type === "plain" ? (
          <SpeechRun key={i} text={part.text} indexOffset={offset} {...rest} />
        ) : (
          <PersonaSpan key={i} name={part.name}>
            <SpeechRun text={part.text} indexOffset={offset} persona={{ name: part.name }} {...rest} />
          </PersonaSpan>
        )
      )}
    </>
  );
}

/**
 * One text group, with its callouts in the place the agent wrote them. Prose
 * between them renders through AssistantSpeechText; each prose part's speech
 * offset continues from the parts before it, counting speech inside a callout
 * as playback does. With prose hidden, only the callouts render.
 */
function AssistantTextGroup({
  text,
  indexOffset,
  showProse,
  onZoomView,
  ...speech
}: {
  text: string;
  indexOffset: number;
  showProse: boolean;
  activeIndex: number | null;
  segmentStates: Record<number, SpeechSegmentState>;
  segmentFailures: Record<number, string>;
  onZoomView?: OnZoomView;
}) {
  const parts = useMemo(() => {
    const out: { part: CalloutPart; offset: number }[] = [];
    let offset = indexOffset;
    for (const part of splitCalloutParts(text)) {
      out.push({ part, offset });
      offset += countSpeech(part.type === "text" ? part.text : part.callout.body);
    }
    return out;
  }, [text, indexOffset]);
  return (
    <>
      {parts.map(({ part, offset }, i) =>
        part.type === "callout" ? (
          <CalloutBlock key={i} callout={part.callout} onZoomView={onZoomView} />
        ) : showProse ? (
          <AssistantSpeechText key={i} text={part.text} indexOffset={offset} onZoomView={onZoomView} {...speech} />
        ) : null
      )}
    </>
  );
}

export function AssistantMessage({
  entries,
  debugView,
  speechPlaying,
  speechActiveIndex,
  speechSegmentStates,
  speechSegmentFailures,
  anySpeechPlaying,
  speechCanSkip,
  onStopSpeech,
  onSkipSpeech,
  onReplaySpeech,
  onZoomView,
  proseEnabled,
}: {
  entries: SessionEntry[];
  debugView?: boolean;
  /** This message's speech is the one currently playing. */
  speechPlaying?: boolean;
  /** Absolute index of the segment currently playing in this message, or null. */
  speechActiveIndex?: number | null;
  /** Per-segment progress, including failures that remain after playback advances. */
  speechSegmentStates?: Record<number, SpeechSegmentState>;
  /** Why each failed segment failed, keyed like `speechSegmentStates`. */
  speechSegmentFailures?: Record<number, string>;
  /** Some speech (this message or another) is currently playing. */
  anySpeechPlaying?: boolean;
  /** A next segment exists in the currently-playing queue. */
  speechCanSkip?: boolean;
  onStopSpeech?: () => void;
  onSkipSpeech?: () => void;
  onReplaySpeech?: (options: ReplaySpeechOptions) => void;
  onZoomView?: OnZoomView;
  /** When false, untagged prose hides; only callouts and acks render. Default true. */
  proseEnabled?: boolean;
}) {
  const grouped = groupIntoParts(entries, { fold: debugView !== true });
  const allText = entries.flatMap((e) =>
    e.content.filter((b) => b.type === "text").map((b) => b.text ?? "")
  ).join("\n");
  const restoreSlot = useSpeechRestoreSlot();
  const hasSpeech = hasAssistantSpeech(allText);
  const isPlaying = speechPlaying === true;
  const segments = useMemo(() => (hasSpeech ? parseAllSpeechTags(allText) : []), [hasSpeech, allText]);
  const messageId = entries[0]?.uuid ?? "";
  // Callouts render in text order inside each group (AssistantTextGroup).
  // Acks are rendered as badges on the preceding user message — see InteractiveChat.
  const showProse = proseEnabled !== false;
  const activeIndex = speechActiveIndex === undefined ? null : speechActiveIndex;
  const segmentStates = speechSegmentStates ?? {};
  const segmentFailures = speechSegmentFailures ?? {};

  // Absolute speech-segment index at the start of each group, so a chunk's
  // highlight index stays correct even when tool activity splits the message
  // into multiple text groups.
  const groupSpeechOffsets = useMemo(() => {
    const offsets: number[] = [];
    let count = 0;
    for (const group of grouped) {
      offsets.push(count);
      if (group.kind === "text") count += countSpeech(group.text);
    }
    return offsets;
  }, [grouped]);

  return (
    <MaterialContext.Provider value>
      <div className="bbx-chat-reply-material px-3 sm:px-6 py-2">
        {/* Zero-height sticky bar pinned to the top-right of the message. It
            takes no vertical space (h-0, so prose doesn't shift) and sticks
            within this message's bounds as the list scrolls: the speaker icon
            stays visible while a tall message is read, then releases when the
            message's bottom scrolls past. Lives OUTSIDE the overflow-hidden
            content wrapper below — a sticky child of an overflow:hidden box
            would stick within that short non-scrolling box, not the message
            list. pointer-events-none keeps the empty bar from blocking text
            selection; the icon itself re-enables pointer events. */}
        {!debugView && hasSpeech ? (
          <div className="sticky top-2 z-10 h-0 flex justify-end items-start pointer-events-none" style={{ paddingRight: restoreSlot ? "3rem" : undefined }}>
            <div className="flex items-center gap-2 pointer-events-auto">
              <SpeechMenu
                  segments={segments}
                  playing={isPlaying}
                  anyPlaying={anySpeechPlaying === true}
                  canSkip={speechCanSkip === true}
                  onStop={() => onStopSpeech?.()}
                  onSkip={() => onSkipSpeech?.()}
                  onReplay={(fromIndex) => onReplaySpeech?.({ messageId, segments, fromIndex })}
                />
            </div>
          </div>
        ) : null}
        {/* min-w-0 overflow-hidden clips wide/unbreakable content (long code,
            tables, URLs) so it can't stretch the message width. Kept here as a
            sibling of the sticky bar, not an ancestor, so it doesn't capture the
            icon's sticky positioning. */}
        <div className="min-w-0 overflow-hidden">
          {grouped.map((group, i) =>
            group.kind === "text" ? (
              debugView ? (
                showProse ? <Pre key={i} size="xs" boxed className="bbx-chat-plate">{group.text}</Pre> : null
              ) : (
                <AssistantTextGroup
                  key={i}
                  text={group.text}
                  indexOffset={groupSpeechOffsets[i] ?? 0}
                  showProse={showProse ? group.proseHidden !== true : false}
                  activeIndex={activeIndex}
                  segmentStates={segmentStates}
                  segmentFailures={segmentFailures}
                  onZoomView={onZoomView}
                />
              )
            ) : group.kind === "opened" ? (
              // Shown even with prose off: the person's view changed, and this says why.
              <CardOpenedRow key={i} target={group.target} why={group.why} onZoomView={onZoomView} />
            ) : !showProse ? null : group.kind === "update" ? (
              <p key={i} className="my-1 text-sm text-card-soft whitespace-pre-wrap">{group.text}</p>
            ) : (
              <ActivityGroup key={i} parts={group.parts} />
            )
          )}
        </div>
      </div>
    </MaterialContext.Provider>
  );
}

/**
 * Render a compaction notification as a collapsed details element.
 */
export function CompactionMessage({ entries }: { entries: SessionEntry[] }) {
  const text = entries
    .flatMap((e) => e.content.filter((b) => b.type === "text").map((b) => b.text ?? ""))
    .join("\n")
    .trim();

  return (
    <div className="flex justify-center py-2">
      <details className="bbx-chat-meta-material text-xs text-card-soft max-w-[80%]">
        <summary className="cursor-pointer text-center hover:text-card-ink">
          Context compacted
        </summary>
        {text && text !== "Conversation compacted" ? (
          <div className="bbx-chat-plate mt-2 text-left bg-warm-50 rounded p-3 text-warm-700 whitespace-pre-wrap max-h-60 overflow-auto">
            {text}
          </div>
        ) : null}
      </details>
    </div>
  );
}

/**
 * Render an interrupted-turn marker — shown where a response was cancelled.
 */
export function InterruptedMessage() {
  return (
    <div className="flex justify-center py-2">
      <span className="bbx-chat-meta-material text-xs text-card-soft">Request interrupted</span>
    </div>
  );
}

/**
 * Render an agent-authored self-note. Distinct from user bubbles — it's
 * not conversational content; it's a background activity record.
 */
export function SelfNoteMessage({ note }: { note: SelfNoteInfo }) {
  const commitShort = note.commit ? note.commit.substring(0, 7) : null;
  return (
    <div className="py-2 px-3 sm:px-6">
      <div className="bbx-chat-meta-material mx-auto max-w-2xl border-l-2 border-warm-300 bg-warm-50/60 rounded-r px-3 py-2 text-sm text-card-soft">
        <div className="flex items-center gap-2 text-[0.6875rem] uppercase tracking-wider text-card-soft mb-1">
          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M9 12h6M9 16h6M9 8h6M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-3-7 3z" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>self-note</span>
          {note.ref ? (
            <span className="normal-case tracking-normal text-card-soft truncate">· {note.ref}</span>
          ) : null}
          {commitShort ? (
            <span className="normal-case tracking-normal text-card-soft font-mono">· {commitShort}</span>
          ) : null}
        </div>
        <div className="whitespace-pre-wrap break-words">{note.body}</div>
      </div>
    </div>
  );
}

export { UserMessage } from "../user-message/view";
export { groupMessages, extractChatImages, type MessageGroup } from "../message-parsing";
export type { OnZoomView } from "../markdown-rendering";
