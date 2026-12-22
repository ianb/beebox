/**
 * The keyword-pill / selection-pill text renderer for a user message body.
 * Split out of user-message.tsx to keep that file under the line limit —
 * this is the self-contained "send"/"user-selection" tag parsing + display.
 */

import { decodeXmlAttr } from "@shared/self-note";
import { displayName } from "../../lib/display-name";
import { snippet } from "../../lib/snippet";
import { stripUserDisplayTags } from "./message-parsing";
import { cardMessageParts } from "@shared/card-message";
import { useWorkspace } from "./workspace/WorkspaceProvider/provider";
import { cardTarget } from "./workspace/use-open-beside/hook";

const REF_ATTR_RE = /\bref="([^"]*)"/i;
const POSITION_ATTR_RE = /\bpos="([^"]*)"/i;
const PLACEMENT_ATTR_RE = /\bplacement="([^"]*)"/i;
const STATE_ATTR_RE = /\bstate="([^"]*)"/i;
const HOST_ATTR_RE = /\bhost="([^"]*)"/i;

function readAttr(attrs: string, re: RegExp): string {
  const match = re.exec(attrs)?.[1];
  return match !== undefined ? decodeXmlAttr(match) : "";
}

function docBasename(ref: string): string {
  // A selection quoted from the chat transcript has no ref.
  if (ref === "") return "chat";
  return displayName(ref);
}

/** Pill shown in a sent user message for an attached document selection. */
function MessageSelectionPill({ text, sourceRef, position, placement, state, host }: { text: string; sourceRef: string; position: string; placement: string; state: string; host: string }) {
  // A point in a figure carries its state; its text is a label, not a quote.
  const titleParts = state === "" ? [`"${text}"`, docBasename(sourceRef)] : [text, state, ...(host === "" ? [] : [`in ${host === "chat" ? "the chat" : docBasename(host)}`])];
  if (position !== "") titleParts.push(position);
  if (placement !== "") titleParts.push(placement);
  return (
    <span
      className="bbx-chat-user-token inline-flex items-center gap-1 bg-black/15 rounded-full px-2 py-0.5 text-xs font-medium align-baseline"
      title={titleParts.join(" — ")}
    >
      <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h4m3 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
      <span className="truncate max-w-[12rem]">{state === "" ? snippet(text, 32) : text}</span>
    </span>
  );
}

/**
 * A card button's press or an opener (plan:card-action-buttons): the words the
 * agent received, then a line naming the card it came from, which opens it.
 * The person pressed it, so it stays their message; the line is what says it
 * was not typed.
 */
function CardMessagePart({ text, cardRef }: { text: string; cardRef: string }) {
  const workspace = useWorkspace();
  const path = cardRef.replace(/^\/+/, "");
  const name = displayName(path);
  return (
    <span className="bbx-chat-card-message" data-card-message={path}>
      <span>{text}</span>
      <span className="block mt-1 text-xs opacity-80">
        {"from "}
        {workspace === null ? <span>{name}</span> : (
          <button type="button" className="underline decoration-dotted underline-offset-2" onClick={() => { workspace.open(cardTarget(path), { label: name }); }}>
            {name}
          </button>
        )}
      </span>
    </span>
  );
}

type MessagePart =
  | { type: "text"; value: string }
  | { type: "card"; text: string; cardRef: string }
  | { type: "send"; phrase: string }
  | { type: "selection"; text: string; sourceRef: string; position: string; placement: string; state: string; host: string }
  | { type: "unsure"; word: string };

export function UserMessageText({ text, attachedFileIds }: { text: string; attachedFileIds?: ReadonlySet<number> }) {
  const stripped = stripUserDisplayTags(text, { attachedFileIds });

  const parts: MessagePart[] = [];
  // Pills: <send-message phrase="…"/> / <send-close-message phrase="…"/> /
  // <send-checkpoint-message phrase="…"/> (voice keyword — every send variant
  // renders the same pill; attributes after `phrase`, such as `heard="live"`,
  // do not change it),
  // <user-selection ref="…" pos="…">quoted text</user-selection> (attached
  // document text), and <unsure>word</unsure> (a low-confidence dictated word,
  // Track 4 of plan:transcript-confidence — see message-parsing.ts's
  // stripUserDisplayTags for why the wrapper survives that generic strip: only
  // the <speech>/<typed> shell tags are stripped there, not inner markers),
  // and <card-message ref="…">words</card-message> (a card button's press or
  // an opener, plan:card-action-buttons).
  const tagRe = /<send(?:-close|-checkpoint)?-message\s+phrase="([^"]*?)"[^>]*\/>|<user-selection\b([^>]*)>([\S\s]*?)<\/user-selection>|<unsure>([\S\s]*?)<\/unsure>|<card-message\b([^>]*)>([\S\s]*?)<\/card-message>/gi;
  let lastIndex = 0;
  let match;
  while ((match = tagRe.exec(stripped)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: "text", value: stripped.slice(lastIndex, match.index) });
    }
    // `.at()` (not `match[n]`): the pattern alternates between capture-group
    // sets, so whichever branch DIDN'T match has its groups genuinely
    // undefined at runtime — but TS's built-in RegExpExecArray types a plain
    // index read as always `string` (it doesn't model alternation), whereas
    // `.at()` is honestly `string | undefined`.
    const sendPhrase = match.at(1);
    const selectionAttrs = match.at(2);
    const selectionText = match.at(3);
    const unsureWord = match.at(4);
    const cardAttrs = match.at(5);
    if (cardAttrs !== undefined) {
      const card = cardMessageParts(cardAttrs, match.at(6) ?? "");
      parts.push({ type: "card", text: card.text, cardRef: card.ref });
    } else if (sendPhrase !== undefined) {
      parts.push({ type: "send", phrase: sendPhrase.replace(/&quot;/g, '"').replace(/&amp;/g, "&") });
    } else if (unsureWord !== undefined) {
      parts.push({ type: "unsure", word: decodeXmlAttr(unsureWord) });
    } else {
      const attrs = selectionAttrs ?? "";
      parts.push({
        type: "selection",
        text: decodeXmlAttr(selectionText ?? ""),
        sourceRef: readAttr(attrs, REF_ATTR_RE),
        position: readAttr(attrs, POSITION_ATTR_RE),
        placement: readAttr(attrs, PLACEMENT_ATTR_RE),
        state: readAttr(attrs, STATE_ATTR_RE),
        host: readAttr(attrs, HOST_ATTR_RE),
      });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < stripped.length) {
    parts.push({ type: "text", value: stripped.slice(lastIndex) });
  }

  const hasPill = parts.some((p) => p.type !== "text");
  if (!hasPill) {
    return <>{stripped.trim()}</>;
  }

  return (
    <>
      {parts.map((p, i) => {
        if (p.type === "text") {
          return <span key={i}>{p.value}</span>;
        }
        if (p.type === "card") {
          return <CardMessagePart key={i} text={p.text} cardRef={p.cardRef} />;
        }
        if (p.type === "selection") {
          return <MessageSelectionPill key={i} text={p.text} sourceRef={p.sourceRef} position={p.position} placement={p.placement} state={p.state} host={p.host} />;
        }
        if (p.type === "unsure") {
          // Subtle mark for a word the transcriber had low acoustic
          // confidence in (plan:transcript-confidence — no
          // tooltip/legend, boxholder decision 2026-08-15). A dotted
          // underline in a muted variant of the bubble's own white text
          // reads in both themes without a new palette token, matching the
          // opacity-based "muted" convention already used in this file
          // (PendingIndicator's text-white/70).
          return (
            <span key={i} className="bbx-chat-user-unsure underline decoration-dotted decoration-white/40 underline-offset-2">
              {p.word}
            </span>
          );
        }
        return (
          <span key={i} className="bbx-chat-user-token inline-flex items-center gap-1 bg-black/15 rounded-full px-2 py-0.5 text-xs font-medium">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
            </svg>
            {p.phrase}
          </span>
        );
      })}
    </>
  );
}
