/**
 * What a source's store holds between runs, and the line shapes of its logs.
 * These are plain JSON values with a zod schema each, because `store.ts`
 * reads them from disk; `apply/core.ts` computes the next ones. See
 * plan:web-data-sources (Track A).
 */

import { z } from "zod";
import { FAILURE_KINDS, FileRefSchema, RunFailureSchema, WarningSchema } from "./result.js";

export const StoredRecordSchema = z.object({
  id: z.string(),
  data: z.unknown(),
  target: z.string().optional(),
  at: z.string().optional(),
  fingerprint: z.string().optional(),
  files: z.array(FileRefSchema).optional(),
  /** When a run first returned it. */
  firstSeen: z.string(),
  /** When a run last returned it (a `keep` counts; an `unchanged` run does not). */
  lastSeen: z.string(),
  /** In a `recent` source: the first read that listed the record's part of the site without it. Cleared when a run returns it. */
  offSince: z.string().optional(),
  /** In a `full-set` source: absent from the last good read, and not yet believed gone. `reads`: good reads in a row without it. */
  missing: z.object({ since: z.string(), reads: z.number().int().min(1) }).optional(),
  /** Set when the record left the site; the record stays as the card's retention says. */
  gone: z.object({ at: z.string(), kind: z.enum(["gone", "ended"]) }).optional(),
});
export type StoredRecord = z.infer<typeof StoredRecordSchema>;

/** A continuous stretch of one failure kind. One response per episode. */
const EpisodeSchema = z.object({
  failure: RunFailureSchema,
  since: z.string(),
  /** When an agent was woken to repair it. Still failing a day later, the person is told. */
  repairAt: z.string().optional(),
  /** Stamped when the person was told. */
  notifiedAt: z.string().optional(),
});
export type Episode = z.infer<typeof EpisodeSchema>;

const TargetStateSchema = z.object({
  lastOk: z.string().optional(),
  episode: EpisodeSchema.optional(),
  /**
   * Set when a by-target run did not list this target at all: the recipe no
   * longer reads it (it was taken out of the params). Its records stay, and
   * it no longer counts toward the source's freshness.
   */
  unreportedSince: z.string().optional(),
});
export type TargetState = z.infer<typeof TargetStateSchema>;

export const StoreMetaSchema = z.object({
  /** The next change's sequence number. Starts at 1 and never goes back. */
  nextSeq: z.number().int().min(1),
  /** Names this numbering of changes in a reader's position (`position.ts`). Given at the first run; a rebaseline keeps it. */
  storeId: z.string().optional(),
  /** A successful run has stored records (possibly zero). */
  baselined: z.boolean(),
  lastOk: z.string().optional(),
  /** The last successful run read the whole set (coverage `complete`). */
  lastComplete: z.boolean().optional(),
  lastAttempt: z.string().optional(),
  latest: z.union([z.object({ kind: z.literal("ok") }), RunFailureSchema]).optional(),
  cursor: z.string().optional(),
  schemaHash: z.string().optional(),
  episode: EpisodeSchema.optional(),
  targets: z.record(z.string(), TargetStateSchema),
  /** When a repair agent was last woken for this source. */
  lastRepairAt: z.string().optional(),
  /** Validators remembered per URL for conditional requests. */
  http: z.record(z.string(), z.object({ etag: z.string().optional(), lastModified: z.string().optional() })).optional(),
});
export type StoreMeta = z.infer<typeof StoreMetaSchema>;

export interface StoreState {
  meta: StoreMeta;
  records: StoredRecord[];
}

export function emptyState(): StoreState {
  return { meta: { nextSeq: 1, baselined: false, targets: {} }, records: [] };
}

export const CHANGE_KINDS = ["added", "changed", "gone", "ended", "returned", "status"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

const onRecord = { id: z.string(), target: z.string().optional() };
const ChangeBodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("added"), ...onRecord, data: z.unknown() }),
  z.object({ kind: z.literal("changed"), ...onRecord, before: z.unknown(), after: z.unknown() }),
  z.object({ kind: z.literal("gone"), ...onRecord, data: z.unknown() }),
  z.object({ kind: z.literal("ended"), ...onRecord, data: z.unknown() }),
  z.object({ kind: z.literal("returned"), ...onRecord, data: z.unknown(), before: z.unknown() }),
  z.object({
    kind: z.literal("status"),
    status: z.enum(["ok", "baseline", ...FAILURE_KINDS]),
    target: z.string().optional(),
    detail: z.string().optional(),
  }),
]);
export type ChangeBody = z.infer<typeof ChangeBodySchema>;

/** One line of `changes.jsonl`. A reader's position is a `seq`. */
export const ChangeSchema = ChangeBodySchema.and(z.object({ seq: z.number().int(), at: z.string() }));
export type Change = z.infer<typeof ChangeSchema>;

const RunCountsSchema = z.object({
  returned: z.number(),
  added: z.number(),
  changed: z.number(),
  gone: z.number(),
  ended: z.number(),
  reappeared: z.number(),
  /** Absent from this read and not yet believed gone. Left out when none. */
  missing: z.number().optional(),
});
export type RunCounts = z.infer<typeof RunCountsSchema>;

/** One line of `runs.jsonl`. */
export const RunEntrySchema = z.object({
  at: z.string(),
  kind: z.enum(["ok", ...FAILURE_KINDS, "skipped"]),
  detail: z.string().optional(),
  unchanged: z.literal(true).optional(),
  baseline: z.literal(true).optional(),
  counts: RunCountsSchema.optional(),
  /** Targets that failed in a run that was otherwise `ok`. */
  failedTargets: z.record(z.string(), z.enum(FAILURE_KINDS)).optional(),
  warnings: z.array(WarningSchema).optional(),
});
export type RunEntry = z.infer<typeof RunEntrySchema>;
