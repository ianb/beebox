/**
 * What the person saw during one turn, and when. Pure: a list of timed events
 * goes in, the turn's clocks and reply come out.
 *
 * Visible text follows the chat page (`groupIntoParts` in
 * `src/frontend/src/components/chat/assistant-parts.ts`): prose, speech and
 * callouts show; `<ack>` is a chip and not words; thinking is hidden. A
 * progress update arrives in a thinking block but the page draws it, so it
 * counts as the first thing seen. It is a note on the work and never the answer.
 *
 * Some turns end with a chip and no words ("added to this week's errands"). The
 * chip is then the answer, and its time is the answer's time.
 */

import { stripChatAppTags } from "../../../shared/chat-tags.js";
import { stripPersonaShells } from "../../../shared/persona-tags.js";
import type { RunTurn } from "../types.js";

/** `at` is milliseconds from the send. */
export type TurnEvent =
  /** A piece of a text block; pieces with the same `block` join up. */
  | { at: number; kind: "text"; block: number; text: string }
  | { at: number; kind: "update"; text: string }
  | { at: number; kind: "tool"; name: string }
  /** Bee Box handed the message to the engine, or the model began a call or a part of one. Not seen by the person; it says where a wait went. */
  | { at: number; kind: "step"; step: "handed-over" | "call" | "thinking" | "text" | "tool-input" };

const HIDDEN = [
  /<ack\b[^>]*?(?:\/\s*>|>[\S\s]*?(?:<\/ack\s*>|$))/gi,
  // The chat page also reads an ack written with its kind as the tag name.
  /<(created|appended|edited|todo-added|todo-completed|no-response)(?=[\s/>])[^>]*?(?:\/\s*>|>[\S\s]*?(?:<\/\1\s*>|$))/gi,
  /<(instructions|schedule)\b[^>]*>[\S\s]*?(?:<\/\1\s*>|$)/gi,
];
const SHELLS = /<\/?(?:speech|callout|cancel-schedule)\b[^>]*>/gi;
/** A tag still arriving: `<spee` with no `>` yet. */
const UNFINISHED_TAG = /<\/?[a-z][^<>]*$|<$/i;

export function visibleText(raw: string): string {
  let text = stripPersonaShells(stripChatAppTags(raw));
  for (const hidden of HIDDEN) text = text.replace(hidden, "");
  return text.replace(SHELLS, "").replace(UNFINISHED_TAG, "").trim();
}

/** An ack the page draws as a chip. `no-response` draws nothing. */
const CHIP = /<(?:ack\b(?![^>]*\bno-response\b)|created|appended|edited|todo-added|todo-completed)[^>]*>/i;

interface Shown {
  /** Place in the event list of the piece that first made the block visible. */
  index: number;
  at: number;
  text: string;
  isAnswer: boolean;
}

function shownTexts(events: TurnEvent[]): Shown[] {
  const raw = new Map<number, string>();
  const blocks = new Map<number, Shown>();
  const shown: Shown[] = [];
  for (const [index, event] of events.entries()) {
    if (event.kind === "tool" || event.kind === "step") continue;
    if (event.kind === "update") {
      if (event.text.trim() !== "") shown.push({ index, at: event.at, text: event.text.trim(), isAnswer: false });
      continue;
    }
    const whole = (raw.get(event.block) ?? "") + event.text;
    raw.set(event.block, whole);
    const text = visibleText(whole);
    const known = blocks.get(event.block);
    if (known !== undefined) known.text = text;
    else if (text !== "") {
      const block = { index, at: event.at, text, isAnswer: true };
      blocks.set(event.block, block);
      shown.push(block);
    }
  }
  return shown;
}

/** When the first whole chip arrived. */
function chipAt(events: TurnEvent[]): number | null {
  const raw = new Map<number, string>();
  for (const event of events) {
    if (event.kind !== "text") continue;
    const whole = (raw.get(event.block) ?? "") + event.text;
    raw.set(event.block, whole);
    if (CHIP.test(whole)) return event.at;
  }
  return null;
}

/** The clocks and words of a turn, apart from when it settled. */
export function readTurn(events: TurnEvent[]): Pick<RunTurn, "firstVisibleMs" | "answerMs" | "reply" | "tools"> {
  const shown = shownTexts(events);
  const lastTool = events.findLastIndex((event) => event.kind === "tool");
  return {
    firstVisibleMs: shown[0]?.at ?? null,
    answerMs: shown.find((text) => text.isAnswer && text.index > lastTool)?.at ?? chipAt(events.slice(lastTool + 1)),
    reply: shown.map((text) => text.text).join("\n\n"),
    tools: events.flatMap((event) => (event.kind === "tool" ? [event.name] : [])),
  };
}
