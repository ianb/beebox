/**
 * pi's files in a box, read without loading pi: where its state lives
 * (`.beebox/pi/`, gitignored and backed up with the rest of `.beebox/`), and
 * the token usage its session files record, for `syncUsage`.
 *
 * pi records usage on every assistant message and on `usage` entries
 * (`docs/session-format.md` in the pi package), so it is read in place, as
 * Claude's JSONL is, with no ledger of its own. The usage database prices a
 * call from the shared price table; pi's own dollar estimate stays in the run's output.
 */

import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { errnoCode } from "../shared/error-guards.js";
import { jsonlLines } from "../lib/jsonl-lines.js";
import type { UsageCall } from "./claude-usage.js";

/** pi's `agentDir`. `auth.json` stays empty: the key is handed to pi in memory. */
export function piAgentDir(boxRoot: string): string {
  return join(boxRoot, ".beebox", "pi", "agent");
}

/** pi's session files, `<timestamp>_<session id>.jsonl`. */
export function piSessionsDir(boxRoot: string): string {
  return join(boxRoot, ".beebox", "pi", "sessions");
}

const usageSchema = z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number() });

/** The two entry shapes that carry usage; anything else, and any malformed line, is skipped. */
const usageEntrySchema = z.union([
  z.object({
    type: z.literal("message"),
    timestamp: z.string(),
    message: z.object({ role: z.literal("assistant"), model: z.string(), usage: usageSchema }),
  }),
  z.object({ type: z.literal("usage"), timestamp: z.string(), model: z.string(), usage: usageSchema }),
]);

function parseUsageLine(line: string): z.infer<typeof usageEntrySchema> | null {
  try {
    const parsed = usageEntrySchema.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : null;
  } catch (_error) {
    return null;
  }
}

/** The model calls one pi session file records. pi does not say which cache it wrote to, so writes count as five-minute ones. */
export async function readPiCalls(sessionPath: string): Promise<UsageCall[]> {
  const calls: UsageCall[] = [];
  for await (const line of jsonlLines(createReadStream(sessionPath, { encoding: "utf-8" }))) {
    const entry = parseUsageLine(line);
    if (entry === null) continue;
    const { model, usage } = entry.type === "message" ? entry.message : entry;
    calls.push({
      date: entry.timestamp.slice(0, 10),
      model,
      tokens: { input: usage.input, output: usage.output, cacheWrite5m: usage.cacheWrite, cacheWrite1h: 0, cacheRead: usage.cacheRead },
    });
  }
  return calls;
}

/** The box's pi session files. pi names them `<timestamp>_<session id>.jsonl`. */
export async function listPiSessionFiles(boxRoot: string): Promise<Array<{ sessionId: string; path: string }>> {
  const dir = piSessionsDir(boxRoot);
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return [];
    throw error;
  }
  return names.flatMap((name) => {
    const match = /^[^_]+_(.+)\.jsonl$/.exec(name);
    return match?.[1] === undefined ? [] : [{ sessionId: match[1], path: join(dir, name) }];
  });
}
