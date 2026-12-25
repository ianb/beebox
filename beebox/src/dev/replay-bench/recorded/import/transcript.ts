/**
 * Splits a Claude Code transcript into turns: each message put to the box, and
 * everything the box did until the next one. Pure; reads only the lines given.
 */

import { stripSpeechWrappers } from "../../../../cli/lib/session-text.js";
import { stripChatAppTags } from "../../../../shared/chat-tags.js";
import { isRecord } from "../../../../shared/is-record.js";
import { visibleText } from "../../../../shared/visible-chat-text.js";

export interface ToolUse {
  name: string;
  input: Record<string, unknown>;
}

/** What the person's page told the box beside the words; `ChatSession` takes these with a send. */
export interface SendContext {
  channel: string | null;
  openCard: string | null;
  prose: string | null;
}

export interface RecordedTurn {
  /** ISO time the message reached the box. */
  sentAt: string;
  /** ISO time of the turn's last entry. */
  endedAt: string;
  /** The message with its wrapper (`<typed …>`), and without the `<chat-app>` snapshot. */
  message: string;
  context: SendContext;
  /** False for a notice, a scheduled message or a note the box left itself. */
  fromPerson: boolean;
  /** Delivered inside a turn that was already running. */
  duringTurn: boolean;
  images: number;
  /** The words the person was shown. */
  reply: string;
  tools: ToolUse[];
  models: string[];
  interrupted: boolean;
}

/** How a person's words are wrapped. A `<call>` is the record of a call, which nobody sent. */
const PERSON = /^<(?:typed|speech|external-input|question-handoff)\b/;
const INTERRUPTED = "[Request interrupted by user]";

/** The message as the person sent it: `ChatSession` writes a new snapshot for each send. */
export function stripSnapshot(text: string): string {
  return stripChatAppTags(text).trim();
}

function snapshotContext(text: string): SendContext {
  const tag = /<chat-app\b([^>]*)>/.exec(text)?.[1] ?? "";
  const attributes = new Map([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  return { channel: attributes.get("channel") ?? null, openCard: attributes.get("open-card") ?? null, prose: attributes.get("prose") ?? null };
}

function blocksOf(content: unknown): Record<string, unknown>[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? content.filter(isRecord) : [];
}

function textOf(blocks: Record<string, unknown>[]): string {
  return blocks.flatMap((block) => (block["type"] === "text" ? [String(block["text"])] : [])).join("\n");
}

interface Incoming {
  blocks: Record<string, unknown>[];
  duringTurn: boolean;
}

/** The message a line puts to the box, or null for any other line. */
function incomingMessage(entry: Record<string, unknown>): Incoming | null {
  if (entry["isSidechain"] === true || entry["isMeta"] === true) return null;
  const { attachment, message } = entry;
  // A message sent while the box worked has no line of its own (`cli/lib/session-entry.ts`).
  if (entry["type"] === "attachment" && isRecord(attachment) && attachment["type"] === "queued_command" && attachment["hostsOwnTurn"] === true) {
    return { blocks: blocksOf(attachment["prompt"]), duringTurn: true };
  }
  if (entry["type"] !== "user" || !isRecord(message)) return null;
  const blocks = blocksOf(message["content"]);
  const isMessage = textOf(blocks).trim() !== "" && !blocks.some((block) => block["type"] === "tool_result");
  return isMessage ? { blocks, duringTurn: false } : null;
}

function openTurn({ blocks, duringTurn }: Incoming, sentAt: string): RecordedTurn {
  const text = textOf(blocks);
  const message = stripSnapshot(text);
  return {
    sentAt, endedAt: sentAt, message, duringTurn,
    context: snapshotContext(text),
    fromPerson: PERSON.test(message),
    images: blocks.filter((block) => block["type"] === "image").length,
    reply: "", tools: [], models: [], interrupted: false,
  };
}

function addReply(turn: RecordedTurn, message: Record<string, unknown>): void {
  const model = String(message["model"]);
  // The CLI's own words after a failure, such as an API error; no model wrote them.
  if (model === "<synthetic>") {
    turn.interrupted = true;
    return;
  }
  if (!turn.models.includes(model)) turn.models.push(model);
  for (const block of blocksOf(message["content"])) {
    if (block["type"] === "tool_use") turn.tools.push({ name: String(block["name"]), input: isRecord(block["input"]) ? block["input"] : {} });
    if (block["type"] === "text") turn.reply = [turn.reply, visibleText(String(block["text"]))].filter((part) => part !== "").join("\n\n");
  }
}

export function splitTurns(lines: Iterable<string>): RecordedTurn[] {
  const turns: RecordedTurn[] = [];
  for (const line of lines) {
    if (line.trim() === "") continue;
    const entry: unknown = JSON.parse(line);
    if (!isRecord(entry) || typeof entry["timestamp"] !== "string") continue;
    const at = entry["timestamp"];
    const turn = turns.at(-1);
    const incoming = incomingMessage(entry);
    if (incoming !== null && textOf(incoming.blocks).trim().startsWith(INTERRUPTED)) {
      if (turn !== undefined) turn.interrupted = true;
    } else if (incoming !== null) {
      turns.push(openTurn(incoming, at));
    } else if (turn !== undefined && entry["isSidechain"] !== true) {
      if (entry["type"] === "assistant" && isRecord(entry["message"])) addReply(turn, entry["message"]);
      if (entry["isMeta"] !== true && (entry["type"] === "assistant" || entry["type"] === "user")) turn.endedAt = at;
    }
  }
  return turns;
}

/** The conversation before a turn, as the two sides saw it. */
export function historyBefore(turns: readonly RecordedTurn[], index: number): { from: "person" | "box"; text: string }[] {
  return turns.slice(0, index).flatMap((turn) => [
    ...(turn.fromPerson ? [{ from: "person" as const, text: stripSpeechWrappers(turn.message).trim() }] : []),
    { from: "box" as const, text: turn.reply },
  ]).filter(({ text }) => text !== "");
}
