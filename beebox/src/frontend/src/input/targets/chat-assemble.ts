/**
 * Chat-target assembly — the ONE place an Emission becomes a chat wire
 * payload (plan:input-extraction, chunk 1). Replaces the five
 * scattered payload builders (typed handleSend, keyword-voice submit, the
 * desktop/mobile stop-and-send buttons, recovered dictation), whose exact
 * output strings are pinned by src/frontend/test/components/chat.emission-assemble.test.ts.
 *
 * Assembly lives with the target, not the input (design decision recorded
 * in plan:input-widget): the `<typed>`/`<speech>` wrapper rules
 * are ChatTarget's business; the input ships the emission noun. The
 * witness context (what the user was looking at when they sent) is also
 * the target adapter's concern — it arrives here as plain serializable
 * values, never as functions or React state.
 */

import type { ChatImageAttachment } from "../../api-chat";
import { applySelections, escapeAttr, escapeText } from "../../lib/selection/serialize";
import type { Emission } from "../emission";
import { markUnsureWords } from "../unsure-words/mark";
import { wrapLiveGapMarkers } from "../../lib/audio/live-gap-marker";
import { composerToken, composerTokenIn } from "@shared/composer-tokens";

/**
 * Frame state at the moment of sending, pre-formatted as plain values:
 * `localTime` is "HH:MM"; `zoomedView` is the serialized `view:` URI of
 * the zoomed companion view or null; `timePassed` is the "7h"/"2d 4h"
 * gap-since-last-message string or null (callers omit it under 6h,
 * per formatTimePassed).
 */
export interface ChatWitness {
  localTime: string;
  zoomedView: string | null;
  timePassed: string | null;
  /**
   * The notification whose `chat:new` tap started this conversation, carried
   * by its first message only. Absent otherwise.
   */
  notificationOpened?: WitnessNotification | undefined;
}

/** A notification as the witness carries it: plain values from the notification log. */
export interface WitnessNotification {
  id: string;
  title: string;
  body: string;
  /** When it was sent (ISO). */
  at: string;
}

/**
 * The `<notification-opened>` context block, a sibling of the message like
 * `<attachments>`, in the shape the server's `<schedule-fired>` uses. The
 * title and body were written by an agent or script, so they are escaped.
 */
function notificationOpenedBlock(notification: WitnessNotification): string {
  return [
    "",
    `<notification-opened id="${escapeAttr(notification.id)}" sent-at="${escapeAttr(notification.at)}">`,
    escapeText(notification.title),
    ...(notification.body.trim() === "" ? [] : [escapeText(notification.body)]),
    "",
    "The boxholder started this conversation by opening this notification.",
    "</notification-opened>",
  ].join("\n");
}

/** The wire payload for a SEND: the wrapped message + image attachments. */
export interface AssembledChatMessage {
  messageId: string;
  message: string;
  images: readonly ChatImageAttachment[];
}

function witnessAttrs(witness: ChatWitness): string {
  return (
    ` local-time="${witness.localTime}"` +
    (witness.zoomedView !== null ? ` zoomed-view="${witness.zoomedView}"` : "") +
    (witness.timePassed !== null ? ` time-passed="${witness.timePassed}"` : "")
  );
}

/**
 * Assemble an emission into today's exact wire format. Attribute order,
 * the `<attachments>` reference-link block, and selection folding all
 * reproduce the historical per-site builders byte-for-byte — including
 * the stop-and-send paths' behavior, which arrive with empty selections
 * (applySelections with no selections is the identity).
 */
export function assembleChatMessage(
  emission: Emission,
  witness: ChatWitness,
): AssembledChatMessage {
  const attrs = witnessAttrs(witness);
  // `[fileN]` tokens are placemarkers the user can position in the text. A
  // file whose token is missing (voice sends never had one; a typed send's
  // may have been edited out) is noted at the end of the text instead, so
  // the <attachments> block below never lists an unreferenced file.
  // Each file's token AS THE BODY SPELLS IT — a body restored from a draft
  // written before the `#` rename still says `[file1]`, and the <attachments>
  // block below has to label it the same way or the two halves of one message
  // disagree. A file the body never mentions gets the current form, appended.
  const fileTokens = emission.files.map((f) => ({
    file: f,
    token: composerTokenIn(emission.text, { kind: "file", id: f.id }),
  }));
  const missingTokens = fileTokens.filter((e) => e.token === null).map((e) => composerToken("file", e.file.id));
  const text = missingTokens.length === 0
    ? emission.text
    : [emission.text, ...missingTokens].filter((s) => s.length > 0).join(" ");
  // <unsure> marking (Track 3, plan:transcript-confidence) runs on
  // `text` — before selections fold in — so the words-stream alignment never
  // has to reason about `<user-selection>` markup, and never risks landing a
  // wrap partway through one. Selection anchor-matching (below) still works
  // against the marked text; a spoken anchor phrase that happens to include a
  // marked word is a narrow, accepted trade for keeping the marker placement
  // itself simple and never XML-corrupting.
  const confidenceMarked = emission.origin === "voice" && emission.words !== undefined
    ? markUnsureWords(text, { words: emission.words, spokenStart: emission.spokenStart ?? 0 })
    : text;
  // Live text with a gap (plan:live-gap-marker): each `[…]` is
  // speech the live pass never transcribed, sent as unsure. Anywhere in a
  // voice message, HQ included: a marker can arrive in the prefix from an
  // earlier segment folded into the composer.
  const markedText = emission.origin === "voice" ? wrapLiveGapMarkers(confidenceMarked) : confidenceMarked;
  // A card button's press (plan:card-action-buttons): the words are the card's,
  // not the person's typing, so they are escaped like a selection's text, and
  // the marker names the card. It nests inside `<typed>` the way
  // `<user-selection>` does, so attribution and delivery stay a typed message's.
  // A press never reads the composer, so it has no selections to fold in.
  const body = emission.fromCard === undefined
    ? applySelections(markedText, { selections: [...emission.selections] })
    : `<card-message ref="${escapeAttr(emission.fromCard.ref)}">${escapeText(markedText)}</card-message>`;

  // Trust note (Track I): the outer <typed>/<speech> body is deliberately NOT
  // escaped/fenced. It is first-party owner input (the trust root, not an
  // injection vector), and — critically — `applySelections` inserts
  // `<user-selection>` child elements into it that the agent and the display
  // layer both parse as structure, and the body may now carry `<unsure>`
  // marks (Track 3) the same way; uniformly escaping the body would launder
  // those intended tags. The masquerade boundary lives one level down, in
  // selection-serialize's escapeText/escapeAttr on each selection's own
  // text/attrs. Fencing here is reserved for untrusted content (card/job/
  // external bytes), which enters prompts through fenceForPrompt, not this path.
  let wrapped: string;
  if (emission.origin === "typed") {
    wrapped = `<typed${attrs}>${body}</typed>`;
  } else {
    const diarizedAttr = emission.diarized ? " diarized=\"1\"" : "";
    // Every dictated message gets the HQ pass when it can
    // (plan:hq-always), so the marker is on the exception:
    // `stt="live"` says this text is the live transcript — HQ failed, timed
    // out, was skipped by the user, the box has no HQ key, or there was no
    // recording. HQ text carries no `stt`, only `stt-service` naming the
    // engine. Older messages may carry `stt="hq"`, `stt="deepgram"`, or
    // `hq="failed"`; readers (`message-parsing.ts`) still accept them.
    const sttAttr = emission.hqText === true ? "" : " stt=\"live\"";
    const sttServiceAttr = emission.hqText === true && emission.hqService
      ? ` stt-service="${emission.hqService}"`
      : "";
    // Nobody may have meant to speak to the box: a wake phrase opened the mic,
    // and it can be heard by mistake. The agent's voice guidance says how to
    // weigh that.
    const wakeAttr = emission.wakePhrase === undefined ? "" : ` wake-word="${escapeAttr(emission.wakePhrase)}"`;
    // `message-id` (retranscription-in-chat plan, Vocabulary lock-ins) is the
    // emission id — the same value returned as `messageId` below — stamped on every voice send so the
    // message stays addressable after the pending→authoritative uuid swap.
    // Typed sends carry no recording to point back at, so they don't get it.
    const messageIdAttr = ` message-id="${emission.id}"`;
    wrapped = `<speech${sttAttr}${sttServiceAttr}${diarizedAttr}${wakeAttr}${messageIdAttr}${attrs}>${body}</speech>`;
  }

  // File attachments emit a sibling <attachments> block of markdown-style
  // reference links so the agent sees the path each [fileN] token resolves
  // to without inlining the file's bytes. An inline image whose ORIGINAL
  // file landed gets a line of the same shape after the files: the pixels
  // are in the image block, the line is the file to work on. An image with
  // no path (upload failed, or an older client) gets no line — the absence is
  // the signal, and the agent's prompt says so. Readers of `[image#N]` stop
  // at this block (`attachmentsBlockStart`), so the line is never mistaken for
  // a second anchor.
  const imageLines = emission.images.flatMap((image) => image.path === undefined
    ? []
    : [`${composerTokenIn(emission.text, { kind: "image", id: image.id }) ?? composerToken("image", image.id)}: ${image.path}`]);
  const lines = [
    ...fileTokens.map((e) => `${e.token ?? composerToken("file", e.file.id)}: ${e.file.path}`),
    ...imageLines,
  ];
  const attachmentsBlock = lines.length > 0
    ? "\n<attachments>\n" + lines.join("\n") + "\n</attachments>"
    : "";

  return {
    messageId: emission.id,
    message: wrapped + attachmentsBlock + (witness.notificationOpened === undefined ? "" : notificationOpenedBlock(witness.notificationOpened)),
    // The wire body carries only what the server keys the image blocks on;
    // the path reaches it through the message text above.
    images: emission.images.map(({ id, mimeType, dataBase64 }) => ({ id, mimeType, dataBase64 })),
  };
}
