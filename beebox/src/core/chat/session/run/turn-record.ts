/**
 * Turn records: one line in `.beebox/turns.jsonl` for each attempt to answer in
 * a `ChatSession`, with its times, tokens and list-price cost, and no message
 * text (Track 1 of plan:fast-cheap-box).
 *
 * A record opens when the session admits a send, with its clock at the moment the
 * send came in, so the login check counts. It settles once: at the turn's
 * result, or when the send ends without reaching the run, or when the run closes
 * first. A server process that dies mid-turn writes no line for that turn.
 *
 * Usage comes from the raw backend messages, which the chat adapter drops. A
 * result's own `modelUsage` and `total_cost_usd` run over the whole session, so
 * they are not used. Only the main agent's calls count: a background subagent can
 * still be working when the next turn opens, and the stream does not say which
 * turn it belongs to. The stream also leaves out the call that compacts a chat.
 * For what a chat spent, `core/usage.ts` reads the transcripts, which hold both.
 */

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import type { AgentEngine } from "../../../../shared/agent-models.js";
import { priceCall, type CallTokens } from "../../../../shared/model-prices.js";
import { visibleText } from "../../../../shared/visible-chat-text.js";
import type { ChatBackendMessage } from "../../../../services/claude-chat-types.js";
import { claudeCallTokens, claudeUsageSchema, SYNTHETIC_MODEL, type ClaudeUsage } from "../../../claude-usage.js";
import { parseCalloutTags } from "../../callout-tags.js";
import type { ChatSendInput } from "../messages.js";

const TURNS_REL_PATH = ".beebox/turns.jsonl";

/**
 * How an attempt ended. `error-result`: the backend reported a failed turn.
 * `failed-start`: the send never reached a run. `interrupted`: someone or the
 * server stopped it. `closed`: the run ended with no result and nobody asked.
 */
type TurnOutcome = "result" | "error-result" | "failed-start" | "interrupted" | "closed";

interface TurnRecord {
  id: string;
  /** Null when the attempt ended before the harness named a new chat. */
  sessionId: string | null;
  startedAt: string;
  /** What the run was started with; null when the attempt ended before that was settled. */
  engine: AgentEngine | null;
  model: string | null;
  outcome: TurnOutcome;
  /** How long the oldest message in this turn waited in the queue; null when none did. */
  queuedMs: number | null;
  /** From the send to the first text the chat page would show; null when there was none. */
  firstTextMs: number | null;
  settledMs: number;
  /** These three cover the main agent's calls only. They are null when the backend reported no usage on its messages, as Codex and pi do not. */
  modelCalls: number | null;
  tokens: CallTokens | null;
  /** List-price estimate; also null when any call's model has no listed price. */
  costUsd: number | null;
}

interface SeenCall {
  model: string;
  usage: ClaudeUsage;
  /** The call's closing `message_delta` arrived, so `usage` holds the final output count. */
  final: boolean;
}

interface OpenTurn {
  /** The chat's id as last seen: a reset clears the session's own before the run closes. */
  sessionId: string | null;
  startedAt: number;
  queuedMs: number | null;
  dispatched: boolean;
  interrupted: boolean;
  firstTextMs: number | null;
  calls: Map<string, SeenCall>;
  /** The call now streaming. */
  streaming: string | null;
  /** The main agent's streamed text in the current message. */
  text: string;
}

const messageStartSchema = z.object({
  type: z.literal("message_start"),
  message: z.object({ id: z.string(), model: z.string(), usage: claudeUsageSchema }),
});
const messageDeltaSchema = z.object({ type: z.literal("message_delta"), usage: claudeUsageSchema });
const textDeltaSchema = z.object({
  type: z.literal("content_block_delta"),
  delta: z.object({ type: z.literal("text_delta"), text: z.string() }),
});
const streamEventSchema = z.union([messageStartSchema, messageDeltaSchema, textDeltaSchema]);
const assistantCallSchema = z.object({ id: z.string(), model: z.string(), usage: claudeUsageSchema });

/** Whether the page would show any words of `text`. With prose hidden it shows whole callouts only. */
function hasVisibleText(text: string, proseHidden: boolean): boolean {
  return proseHidden ? parseCalloutTags(text).length > 0 : visibleText(text) !== "";
}

/** `later` over `earlier`, keeping the earlier count where the later message leaves one out. */
function mergeUsage(earlier: ClaudeUsage, later: ClaudeUsage): ClaudeUsage {
  return {
    input_tokens: later.input_tokens ?? earlier.input_tokens,
    output_tokens: later.output_tokens ?? earlier.output_tokens,
    cache_creation_input_tokens: later.cache_creation_input_tokens ?? earlier.cache_creation_input_tokens,
    cache_read_input_tokens: later.cache_read_input_tokens ?? earlier.cache_read_input_tokens,
    cache_creation: later.cache_creation ?? earlier.cache_creation,
  };
}

function observeStreamEvent(turn: OpenTurn, event: unknown): void {
  const parsed = streamEventSchema.safeParse(event);
  if (!parsed.success) return;
  switch (parsed.data.type) {
    case "message_start": {
      const { id, model, usage } = parsed.data.message;
      turn.streaming = id;
      turn.calls.set(id, { model, usage, final: false });
      turn.text = "";
      return;
    }
    case "message_delta": {
      const call = turn.streaming === null ? undefined : turn.calls.get(turn.streaming);
      if (call === undefined) return;
      call.usage = mergeUsage(call.usage, parsed.data.usage);
      call.final = true;
      return;
    }
    case "content_block_delta":
      turn.text += parsed.data.delta.text;
      return;
  }
}

/** Take one raw message's usage and text into the open turn; a subagent's message has an owner and is left out. */
function observeMessage(turn: OpenTurn, msg: ChatBackendMessage): void {
  const wire = "provider" in msg ? msg.message : msg;
  if (wire.type === "stream_event") {
    if (wire.parent_tool_use_id === null) observeStreamEvent(turn, wire.event);
    return;
  }
  if (wire.type !== "assistant") return;
  if ("parent_tool_use_id" in wire && wire.parent_tool_use_id !== null) return;
  for (const block of wire.message.content) if (block.type === "text") turn.text += block.text ?? "";
  const call = assistantCallSchema.safeParse(wire.message);
  if (!call.success || call.data.model === SYNTHETIC_MODEL) return;
  const { id, model, usage } = call.data;
  // A streamed block's message repeats the output count from the call's start.
  if (turn.calls.get(id)?.final !== true) turn.calls.set(id, { model, usage, final: false });
}

/** Totals over a turn's calls, each priced alone because a price can depend on the call's prompt size. */
function totalCalls(turn: OpenTurn): Pick<TurnRecord, "modelCalls" | "tokens" | "costUsd"> {
  // Nothing was sent, so nothing was spent; sent with no usage seen is unknown.
  if (turn.dispatched && turn.calls.size === 0) return { modelCalls: null, tokens: null, costUsd: null };
  const tokens: CallTokens = { input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 };
  let costUsd: number | null = 0;
  for (const { model, usage } of turn.calls.values()) {
    const call = claudeCallTokens(usage);
    tokens.input += call.input;
    tokens.output += call.output;
    tokens.cacheWrite5m += call.cacheWrite5m;
    tokens.cacheWrite1h += call.cacheWrite1h;
    tokens.cacheRead += call.cacheRead;
    const cost = priceCall(model, call);
    costUsd = costUsd === null || cost === null ? null : costUsd + cost;
  }
  return { modelCalls: turn.calls.size, tokens, costUsd };
}

/** Synchronous, so lines land in order and a turn's line is on disk before the next turn opens. */
function appendTurnRecord(boxRoot: string, record: TurnRecord): void {
  const filePath = path.join(boxRoot, TURNS_REL_PATH);
  try {
    const dir = path.dirname(filePath);
    // Not recursive: a deleted box must not come back as an empty directory.
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`);
  } catch (e) {
    console.warn(`[ChatSession] could not record a turn in ${filePath}; the chat goes on:`, e);
  }
}

export interface TurnRecorder {
  /** The input went into the queue now. */
  noteQueued(input: ChatSendInput): void;
  /** The next `open` is for these queued inputs, sent as one turn. */
  takeQueued(inputs: readonly ChatSendInput[]): void;
  /** The session admitted a send that came in at `startedAt`. */
  open(startedAt: number): void;
  /** What the run now starting runs. */
  setRun(run: { engine: AgentEngine | undefined; model: string | null }): void;
  /** The send's content went to the run. */
  dispatched(): void;
  /** The send is over. One that never dispatched is a failed start. */
  sendEnded(): void;
  /** Someone, or the server, is stopping the open turn. It settles at its result or its run's close. */
  interrupt(): void;
  /** A raw backend message of the live run. */
  observe(msg: ChatBackendMessage): void;
  /** The run closed. */
  closed(): void;
}

export function createTurnRecorder({ boxRoot, sessionId, now, proseHidden }: {
  boxRoot: string;
  sessionId: () => string | null;
  now: () => number;
  /** The chat's setting to hide prose is on. */
  proseHidden: () => boolean;
}): TurnRecorder {
  const queuedAt = new WeakMap<ChatSendInput, number>();
  let nextQueuedAt: number | null = null;
  let run: { engine: AgentEngine | null; model: string | null } = { engine: null, model: null };
  let turn: OpenTurn | null = null;

  const settle = (outcome: TurnOutcome): void => {
    if (turn === null) return;
    const settled = turn;
    turn = null;
    appendTurnRecord(boxRoot, {
      id: randomUUID(),
      sessionId: sessionId() ?? settled.sessionId,
      startedAt: new Date(settled.startedAt).toISOString(),
      ...run,
      outcome,
      queuedMs: settled.queuedMs,
      firstTextMs: settled.firstTextMs,
      settledMs: now() - settled.startedAt,
      ...totalCalls(settled),
    });
  };

  return {
    noteQueued(input) { queuedAt.set(input, now()); },
    takeQueued(inputs) {
      const times = inputs.flatMap((input) => queuedAt.get(input) ?? []);
      nextQueuedAt = times.length === 0 ? null : Math.min(...times);
    },
    open(startedAt) {
      turn = {
        sessionId: sessionId(), startedAt, queuedMs: nextQueuedAt === null ? null : startedAt - nextQueuedAt,
        dispatched: false, interrupted: false, firstTextMs: null, calls: new Map(), streaming: null, text: "",
      };
      nextQueuedAt = null;
    },
    setRun({ engine, model }) { run = { engine: engine ?? null, model }; },
    dispatched() {
      if (turn === null) return;
      turn.dispatched = true;
      turn.interrupted = false; // a stop before this ended the previous run, and this turn got past it
    },
    sendEnded() { if (turn?.dispatched === false) settle(turn.interrupted ? "interrupted" : "failed-start"); },
    interrupt() {
      if (turn === null) return;
      turn.interrupted = true;
      turn.sessionId = sessionId();
    },
    observe(msg) {
      // A message before dispatch, or with no turn open, belongs to background work.
      if (turn?.dispatched !== true) return;
      const wire = "provider" in msg ? msg.message : msg;
      if (wire.type === "result") {
        // A stop that lost the race to a turn already finishing interrupted nothing.
        if (wire.is_error) settle(turn.interrupted ? "interrupted" : "error-result");
        else settle("result");
        return;
      }
      observeMessage(turn, msg);
      if (turn.firstTextMs === null && hasVisibleText(turn.text, proseHidden())) turn.firstTextMs = now() - turn.startedAt;
    },
    // An undispatched turn is waiting for a new run; this close is the old one's.
    closed() { if (turn?.dispatched === true) settle(turn.interrupted ? "interrupted" : "closed"); },
  };
}
