/**
 * What one schedule's `bbx source watch` and `bbx source due` commands
 * remember between runs: the schedule's carry, as one JSON object with an
 * entry per command. A schedule has one carry however many commands its
 * `runs:` line holds, so the entries are kept apart here. See
 * plan:source-runs-and-readers (Track A).
 */

import { z } from "zod";

const WatchProgressSchema = z.strictObject({
  /** The position (`position.ts`) of the last change handled. */
  at: z.string(),
  /** More changes wait than the watch may pass. It stays held until the schedule card's command changes. */
  held: z.strictObject({
    /** The limit it was held at. */
    max: z.number().int(),
    /** The person has been told. */
    told: z.literal(true).optional(),
  }).optional(),
});
export type WatchProgress = z.infer<typeof WatchProgressSchema>;

const ProgressSchema = z.strictObject({
  /** By source name. */
  watch: z.record(z.string(), WatchProgressSchema).optional(),
  /** By source, field and look-ahead: the delivered record-and-date keys, separated by spaces. */
  due: z.record(z.string(), z.string()).optional(),
});
export type Progress = z.infer<typeof ProgressSchema>;

export type ParsedCarry =
  | { kind: "progress"; progress: Progress }
  /** Written before progress had entries: a number (`watch`) or lines of keys (`due`), with no name on it. */
  | { kind: "unnamed"; text: string }
  | { kind: "malformed" };

export function parseCarry(carry: string): ParsedCarry {
  const text = carry.trim();
  if (text === "") return { kind: "progress", progress: {} };
  // A bare number is valid JSON too; only an object is the form written here.
  if (!text.startsWith("{")) return { kind: "unnamed", text };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (_e) {
    return { kind: "malformed" };
  }
  const parsed = ProgressSchema.safeParse(json);
  return parsed.success ? { kind: "progress", progress: parsed.data } : { kind: "malformed" };
}

export function withWatch(progress: Progress, { source, entry }: { source: string; entry: WatchProgress }): Progress {
  return { ...progress, watch: { ...progress.watch, [source]: entry } };
}

export function withDue(progress: Progress, { key, delivered }: { key: string; delivered: readonly string[] }): Progress {
  return { ...progress, due: { ...progress.due, [key]: delivered.join(" ") } };
}

export interface SourceCommand {
  verb: "run" | "watch" | "due";
  source: string;
}

/** The `bbx source run|watch|due <Name>` commands written in a schedule's `runs:`. One inside a trick is not seen. */
export function sourceCommands(runs: string): SourceCommand[] {
  return [...runs.matchAll(/(?:^|[\s&(;|])bbx source (run|watch|due) ["']?([\w-]+)["']?(?=\s|$)/g)].flatMap((match) => {
    const [, verb, source] = match;
    return source !== undefined && (verb === "run" || verb === "watch" || verb === "due") ? [{ verb, source }] : [];
  });
}
