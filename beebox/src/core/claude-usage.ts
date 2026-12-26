/**
 * Claude Code's token usage: one call's counts, as transcript lines and the
 * Agent SDK's messages both carry them, and every call of a session, read from
 * its transcript and its subagents' (`<project dir>/<sessionId>/subagents/*.jsonl`).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import { errnoCode } from "../shared/error-guards.js";
import { jsonlLines } from "../lib/jsonl-lines.js";
import type { CallTokens } from "../shared/model-prices.js";

/** The model Claude Code names on a message it wrote itself, such as an API error. No model was called. */
export const SYNTHETIC_MODEL = "<synthetic>";

/** Every field is optional: a transcript is external input, and a streamed `message_delta` carries only some of them. */
export const claudeUsageSchema = z.object({
  input_tokens: z.number().nullish(),
  output_tokens: z.number().nullish(),
  cache_creation_input_tokens: z.number().nullish(),
  cache_read_input_tokens: z.number().nullish(),
  cache_creation: z
    .object({
      ephemeral_5m_input_tokens: z.number().nullish(),
      ephemeral_1h_input_tokens: z.number().nullish(),
    })
    .nullish(),
});
export type ClaudeUsage = z.infer<typeof claudeUsageSchema>;

/** Cache writes with no split count as five-minute writes, the API's default. */
export function claudeCallTokens(usage: ClaudeUsage): CallTokens {
  const cacheWrite1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const cacheWrite5m = usage.cache_creation?.ephemeral_5m_input_tokens
    ?? Math.max(0, (usage.cache_creation_input_tokens ?? 0) - cacheWrite1h);
  return {
    input: usage.input_tokens ?? 0,
    output: usage.output_tokens ?? 0,
    cacheWrite5m,
    cacheWrite1h,
    cacheRead: usage.cache_read_input_tokens ?? 0,
  };
}

/** One model call: the day it ended (YYYY-MM-DD, or "unknown"), its model and its tokens. */
export interface UsageCall {
  date: string;
  model: string;
  tokens: CallTokens;
}

/** A reply's line. Together with `compactCallSchema`, the lines that carry usage; every other line fails the parse and is skipped. */
const assistantLineSchema = z.object({
  type: z.literal("assistant"),
  timestamp: z.string().optional(),
  message: z.object({
    id: z.string().optional(),
    model: z.string().optional(),
    usage: claudeUsageSchema,
  }),
});

/**
 * The call that compacts a chat, which Claude Code records only here, with no
 * message id. It writes a line when it sends the call, which names the model,
 * and another when the answer comes, which has the usage. A call that was
 * stopped has only the first, so what it cost is not known.
 */
const compactCallSchema = z.object({
  type: z.literal("attachment"),
  timestamp: z.string().optional(),
  attachment: z.object({
    type: z.literal("model_call"),
    source: z.literal("compact"),
    sent: z.object({ model: z.string() }).optional(),
    came: z.object({ usage: claudeUsageSchema }).optional(),
  }),
});

const usageLineSchema = z.union([assistantLineSchema, compactCallSchema]);

function parseUsageLine(line: string): z.infer<typeof usageLineSchema> | null {
  if (!line.trim()) return null;
  try {
    const parsed = usageLineSchema.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : null;
  } catch (_e) {
    // A partial final line, still being written: the next sync reads it whole.
    return null;
  }
}

const COMPACT_CALLS_FILE = path.join("model-calls", "calls.jsonl.record");

/** A session's transcript, then its subagents' transcripts, then its record of compaction calls. */
export function claudeSessionFiles(transcriptPath: string): string[] {
  const dir = path.join(transcriptPath.slice(0, -".jsonl".length), "subagents");
  try {
    const names = fs.readdirSync(dir).filter((name) => name.endsWith(".jsonl")).toSorted();
    const compactCalls = path.join(dir, COMPACT_CALLS_FILE);
    return [transcriptPath, ...names.map((name) => path.join(dir, name)), ...(fs.existsSync(compactCalls) ? [compactCalls] : [])];
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [transcriptPath];
    throw e;
  }
}

/**
 * Claude Code writes one line per content block, each with the whole call's
 * usage, so the last line of each `message.id` stands for the call. Ids are
 * matched across the files too: a forked subagent's transcript can open with
 * copies of its parent's messages. A line with no id counts on its own.
 */
export async function readClaudeCalls(files: string[]): Promise<UsageCall[]> {
  const byId = new Map<string, UsageCall>();
  const withoutId: UsageCall[] = [];
  for (const file of files) {
    let compactModel: string | undefined;
    for await (const line of jsonlLines(fs.createReadStream(file, { encoding: "utf-8" }))) {
      const entry = parseUsageLine(line);
      if (entry === null) continue;
      const date = (entry.timestamp ?? "").slice(0, 10) || "unknown";
      if (entry.type === "attachment") {
        const { sent, came } = entry.attachment;
        compactModel = sent?.model ?? compactModel;
        if (came !== undefined) withoutId.push({ date, model: compactModel ?? "unknown", tokens: claudeCallTokens(came.usage) });
        continue;
      }
      const { id, model, usage } = entry.message;
      if (model === SYNTHETIC_MODEL) continue;
      const call: UsageCall = { date, model: model ?? "unknown", tokens: claudeCallTokens(usage) };
      if (id === undefined) withoutId.push(call);
      else byId.set(id, call);
    }
  }
  return [...byId.values(), ...withoutId];
}
