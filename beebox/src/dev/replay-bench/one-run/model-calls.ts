/**
 * Every model call a run made. Claude Code writes them to the session's
 * transcript and to one file per subagent, with one line per content block that
 * repeats the whole call's usage; the last line for a message id is the call.
 * Codex reports a turn's total and not its calls.
 */

import { glob, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { readCodexTurnUsage } from "../../../core/codex-usage.js";
import { getSessionDir } from "../../../core/chat/session/transcript-paths.js";
import { parseJudgeResponse, serializeJudgeRequest } from "../../../services/jev-judge.js";
import { postDecisions } from "../../../services/jev-wire.js";
import type { JevService } from "../../../services/jev.js";
import { priceCall, type CallTokens } from "../../../shared/model-prices.js";

export interface ModelCall {
  at: number;
  model: string;
  tokens: CallTokens;
  /** What the provider said the call cost. Absent means the price list decides. */
  costUsd?: number;
}

const count = z.number().nonnegative().optional();
const assistantLine = z.object({
  type: z.literal("assistant"),
  timestamp: z.string(),
  message: z.object({
    id: z.string().optional(),
    model: z.string(),
    usage: z.object({
      input_tokens: count,
      output_tokens: count,
      cache_read_input_tokens: count,
      cache_creation_input_tokens: count,
      cache_creation: z.object({ ephemeral_5m_input_tokens: count, ephemeral_1h_input_tokens: count }).nullish(),
    }),
  }),
});

/** Claude Code's own notices are written as assistant lines with this model. */
const NOT_A_CALL = "<synthetic>";

export function callsInTranscript(text: string): ModelCall[] {
  const calls = new Map<string, ModelCall>();
  for (const [index, line] of text.split("\n").entries()) {
    if (line.trim() === "") continue;
    const parsed = assistantLine.safeParse(JSON.parse(line));
    if (!parsed.success || parsed.data.message.model === NOT_A_CALL) continue;
    const { message, timestamp } = parsed.data;
    const { usage } = message;
    const written = usage.cache_creation_input_tokens ?? 0;
    const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    calls.set(message.id ?? `line ${String(index)}`, {
      at: Date.parse(timestamp),
      model: message.model,
      tokens: {
        input: usage.input_tokens ?? 0,
        output: usage.output_tokens ?? 0,
        cacheWrite5m: written - hour,
        cacheWrite1h: hour,
        cacheRead: usage.cache_read_input_tokens ?? 0,
      },
    });
  }
  return [...calls.values()];
}

/** `chatDir` is where the chat worked: Claude Code keeps transcripts by directory. */
export async function transcriptFiles(chatDir: string): Promise<string[]> {
  const files: string[] = [];
  const dir = getSessionDir(chatDir);
  for await (const file of glob("**/*.jsonl", { cwd: dir })) files.push(join(dir, file));
  return files.toSorted();
}

export async function claudeCalls(chatDir: string): Promise<ModelCall[]> {
  const calls: ModelCall[] = [];
  for (const file of await transcriptFiles(chatDir)) calls.push(...callsInTranscript(await readFile(file, "utf8")));
  return calls;
}

/** One entry per turn, so its token total is right and its count is not a count of calls. */
export async function codexTurns(boxRoot: string): Promise<ModelCall[]> {
  return (await readCodexTurnUsage(boxRoot)).map(({ timestamp, model, usage }) => ({
    at: Date.parse(timestamp),
    model,
    tokens: {
      input: usage.inputTokens - usage.cachedInputTokens - usage.cacheWriteInputTokens,
      output: usage.outputTokens,
      cacheWrite5m: usage.cacheWriteInputTokens,
      cacheWrite1h: 0,
      cacheRead: usage.cachedInputTokens,
    },
  }));
}

/** Every call of an OpenRouter run is the arm's model, whatever name the reply gives it. */
export function pricedAt(price: { input: number; output: number; cacheRead: number }, calls: ModelCall[]): ModelCall[] {
  return calls.map((call) => {
    const { input, output, cacheWrite5m, cacheWrite1h, cacheRead } = call.tokens;
    const costUsd = ((input + cacheWrite5m + cacheWrite1h) * price.input + output * price.output + cacheRead * price.cacheRead) / 1_000_000;
    return { ...call, costUsd };
  });
}

export function addUp(calls: ModelCall[]): { tokens: CallTokens; costUsd: number | null } {
  const tokens: CallTokens = { input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 };
  let costUsd: number | null = 0;
  for (const call of calls) {
    tokens.input += call.tokens.input;
    tokens.output += call.tokens.output;
    tokens.cacheWrite5m += call.tokens.cacheWrite5m;
    tokens.cacheWrite1h += call.tokens.cacheWrite1h;
    tokens.cacheRead += call.tokens.cacheRead;
    const price = call.costUsd ?? priceCall(call.model, call.tokens);
    costUsd = costUsd === null || price === null ? null : costUsd + price;
  }
  return { tokens, costUsd };
}

const spent = z.object({ model: z.string(), usage: z.object({ input_tokens: z.number(), output_tokens: z.number(), cost: z.number() }) });

/** Jev as the box calls it, with each call's tokens and price kept: the box's own service drops them. */
export function createMeteredJev(apiKey: string): { jev: Pick<JevService, "judge">; calls: ModelCall[] } {
  const calls: ModelCall[] = [];
  const judge: JevService["judge"] = async (input) => {
    const at = Date.now();
    const body = await postDecisions(apiKey, serializeJudgeRequest(input));
    const { model, usage } = spent.parse(body);
    calls.push({ at, model, costUsd: usage.cost, tokens: { input: usage.input_tokens, output: usage.output_tokens, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 } });
    return parseJudgeResponse(body, input.questions);
  };
  return { jev: { judge }, calls };
}
