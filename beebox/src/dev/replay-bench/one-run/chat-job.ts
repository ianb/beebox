/**
 * Runs a chat case through the real `ChatSession` and records what the person
 * would have seen. The process is warmed first, as opening the chat page does.
 */

import { ChatSession } from "../../../core/chat/session/run/core.js";
import { CHAT_CHANNELS } from "../../../shared/chat-channel.js";
import type { ChatMessage } from "../../../core/chat/message-types.js";
import { chatSystemPrompt } from "../../../core/chat/session/prompts.js";
import { buildTimezoneContext } from "../../../core/box/config.js";
import { createChatBackend } from "../../../services/claude-chat/core.js";
import { isRecord } from "../../../shared/is-record.js";
import { writesProgressUpdates } from "../../../shared/model-ids.js";
import type { Arm, BenchCase } from "../types.js";
import type { TurnEvent } from "./turn-events.js";

const TURN_LIMIT_MS = 6 * 60_000;

/** One send, before its model calls are counted. */
export interface SentTurn {
  message: string;
  /** Clock time of the send, to match model calls to turns. */
  sentAt: number;
  settledMs: number;
  events: TurnEvent[];
}

class TurnFailedError extends Error {
  readonly reason: string;
  constructor({ ending, detail }: { ending: "engine-error" | "refused" | "closed" | "too-long"; detail?: string | undefined }) {
    const reason = {
      "engine-error": `the engine reported an error: ${detail ?? "no detail"}`,
      refused: `the send was refused: ${detail ?? "no reason given"}`,
      closed: "the run closed with no result",
      "too-long": `no result in ${String(TURN_LIMIT_MS / 60_000)} minutes`,
    }[ending];
    super(`the turn failed: ${reason}`);
    this.name = "TurnFailedError";
    this.reason = reason;
  }
}

/** Turns a chat session's messages into timed events, the way the chat page reads them. */
function createRecorder(): { start: () => number; observe: (message: ChatMessage) => void; events: () => TurnEvent[] } {
  let sentAt = 0;
  let events: TurnEvent[] = [];
  let block = 0;
  let streamed = false;
  const observe = (message: ChatMessage): void => {
    const at = Date.now() - sentAt;
    if (message.type === "stream_event") {
      const { event } = message;
      if (!isRecord(event) || event["type"] !== "content_block_delta" || !isRecord(event["delta"])) return;
      const { type, text } = event["delta"];
      if (type !== "text_delta" || typeof text !== "string") return;
      streamed = true;
      events.push({ at, kind: "text", block, text });
    } else if (message.type === "assistant") {
      for (const content of message.message.content) {
        if (content.type === "tool_use") events.push({ at, kind: "tool", name: content.name ?? "unnamed" });
        else if (content.type === "text" && !streamed) events.push({ at, kind: "text", block, text: content.text ?? "" });
        else if (content.type === "thinking" && writesProgressUpdates(message.message.model)) events.push({ at, kind: "update", text: content.thinking ?? "" });
        block += 1;
      }
      streamed = false;
    }
  };
  return {
    start: () => {
      sentAt = Date.now();
      events = [];
      return sentAt;
    },
    observe,
    events: () => events,
  };
}

/** Resolves at the next result; rejects on a failed turn, a closed run, or the limit. */
function nextResult(session: ChatSession): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => settle(new TurnFailedError({ ending: "too-long" })), TURN_LIMIT_MS);
    const onDone = (message: ChatMessage): void => {
      settle(message.type === "result" && message.is_error ? new TurnFailedError({ ending: "engine-error", detail: message.result ?? message.subtype }) : null);
    };
    const onError = (error: Error): void => settle(error);
    const onClose = (): void => settle(new TurnFailedError({ ending: "closed" }));
    function settle(error: Error | null): void {
      clearTimeout(timer);
      session.off("done", onDone);
      session.off("error", onError);
      session.off("close", onClose);
      if (error === null) resolve();
      else reject(error);
    }
    session.on("done", onDone);
    session.on("error", onError);
    session.on("close", onClose);
  });
}

/** The earlier conversation as text, so that any engine can take it up. */
function withHistory(message: string, history: BenchCase["history"]): string {
  if (history.length === 0) return message;
  const lines = history.map(({ from, text }) => `${from === "person" ? "Them" : "You"}: ${text}`);
  return `<earlier-conversation>\nWhat was said in this chat before now.\n\n${lines.join("\n\n")}\n</earlier-conversation>\n${message}`;
}

export async function runChatJob(boxRoot: string, { benchCase, arm }: { benchCase: BenchCase; arm: Arm }): Promise<SentTurn[]> {
  const backend = createChatBackend();
  const { promptAppend } = arm;
  const { send } = benchCase;
  const channel = CHAT_CHANNELS.find((name) => name === send?.channel);
  const session = new ChatSession(boxRoot, {
    backend,
    engine: arm.engine,
    includePartialMessages: true,
    sessionFile: null,
    modelFile: ".beebox/chat-model.json",
    ...(send === undefined || send.contextDir === "" ? {} : { contextDir: send.contextDir }),
    ...(promptAppend === undefined ? {} : { systemPrompt: async (root) => chatSystemPrompt() + (await buildTimezoneContext(root)) + promptAppend }),
  });
  session.setModel(arm.model);
  if (typeof send?.prose === "string") await session.setFeature("prose", send.prose);
  const recorder = createRecorder();
  session.on("message", recorder.observe);
  try {
    await backend.load?.(arm.engine);
    await backend.prewarm?.({ ...(await session.buildBackendStartOptions()), model: arm.model });
    const turns: SentTurn[] = [];
    for (const [index, message] of benchCase.messages.entries()) {
      const sentAt = recorder.start();
      let result = nextResult(session);
      const refusal: { reason?: string } = {};
      const input = {
        text: index === 0 ? withHistory(message, benchCase.history) : message,
        ...(channel === undefined ? {} : { channel }),
        ...(typeof send?.openCard === "string" ? { openCard: send.openCard } : {}),
      };
      const accepted = await session.send(input, { onRefused: (reason) => { refusal.reason = reason; } });
      if (!accepted) {
        result.catch((_error: unknown) => { /* ignore: the refusal below is the failure */ });
        throw new TurnFailedError({ ending: "refused", detail: refusal.reason });
      }
      await result;
      // Background work reports back in a turn of its own, which belongs to this message.
      while (session.isWorkingInBackground() || session.isBusy()) {
        result = nextResult(session);
        await result;
      }
      await session.whenLeftoversSettled();
      turns.push({ message, sentAt, settledMs: Date.now() - sentAt, events: recorder.events() });
    }
    return turns;
  } finally {
    session.stop();
    await backend.closeWarm?.();
  }
}
