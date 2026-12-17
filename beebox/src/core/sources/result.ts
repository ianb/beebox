/**
 * The run result: the one typed value a source recipe returns for one run.
 * `ok` carries records and says which part of the site the run read; each
 * failure kind says why the run stored nothing. Every consumer branches on the
 * kind, so it is a discriminated union. See plan:web-data-sources (Track A).
 */

import { z } from "zod";
import { isRecord } from "../../shared/is-record.js";

export const FAILURE_KINDS = ["auth-required", "blocked", "changed", "rate-limited", "unreachable", "gone", "needs-review"] as const;
export type FailureKind = (typeof FAILURE_KINDS)[number];

export const RunFailureSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("auth-required"),
    reason: z.enum(["logged-out", "wrong-account", "second-factor"]),
    fixableBy: z.enum(["person", "credential"]),
  }),
  z.strictObject({ kind: z.literal("blocked"), detail: z.string() }),
  z.strictObject({ kind: z.literal("changed"), detail: z.string() }),
  z.strictObject({ kind: z.literal("rate-limited"), retryAfter: z.string().optional() }),
  z.strictObject({ kind: z.literal("unreachable"), detail: z.string() }),
  z.strictObject({ kind: z.literal("gone"), detail: z.string() }),
  /** The recipe read the site and cannot trust what it read (a count fell by half, two pages disagree): an agent must look. */
  z.strictObject({ kind: z.literal("needs-review"), detail: z.string() }),
]);
export type RunFailure = z.infer<typeof RunFailureSchema>;

export const FileRefSchema = z.strictObject({ name: z.string().min(1), hash: z.string().min(1) });
export type FileRef = z.infer<typeof FileRefSchema>;

const RecordId = z.string().min(1).max(512);

const ReadRecordSchema = z.strictObject({
  id: RecordId,
  data: z.unknown(),
  target: z.string().min(1).optional(),
  /** The site's own time for the record, ISO 8601. */
  at: z.string().optional(),
  fingerprint: z.string().optional(),
  files: z.array(FileRefSchema).optional(),
});
export type ReadRecord = z.infer<typeof ReadRecordSchema>;

/** Seen again and not re-read: the stored data stands. */
const KeepRecordSchema = z.strictObject({ id: RecordId, keep: z.literal(true), target: z.string().min(1).optional() });
export type KeepRecord = z.infer<typeof KeepRecordSchema>;

const SourceRecordSchema = z.union([KeepRecordSchema, ReadRecordSchema]);
export type SourceRecord = z.infer<typeof SourceRecordSchema>;

export const WarningSchema = z.strictObject({ code: z.string().min(1), message: z.string() });
export type Warning = z.infer<typeof WarningSchema>;

const CoverageSchema = z.union([
  z.literal("complete"),
  z.strictObject({ targets: z.record(z.string().min(1), z.union([z.literal("ok"), RunFailureSchema])) }),
]);
export type Coverage = z.infer<typeof CoverageSchema>;

/** The largest cursor kept, in characters. */
const CURSOR_MAX = 4096;

const RunOkSchema = z.strictObject({
  kind: z.literal("ok"),
  records: z.array(SourceRecordSchema),
  coverage: CoverageSchema,
  warnings: z.array(WarningSchema),
  cursor: z.string().max(CURSOR_MAX).optional(),
  account: z.string().optional(),
  /** A 304 or an equal fingerprint: the site answered and nothing was read. */
  unchanged: z.literal(true).optional(),
  finished: z.strictObject({ reason: z.string() }).optional(),
});
export type RunOk = z.infer<typeof RunOkSchema>;

export const RunResultSchema = z.union([RunOkSchema, RunFailureSchema]);
export type RunResult = RunOk | RunFailure;

/** A returned item that is not a record: it has no usable id, or a field of the wrong type. */
export interface MalformedRecord {
  /** Its id, when that much is usable: the stored record was seen, and is not absent. */
  id?: string;
  /** The part it names, when it names one. */
  target?: string;
  message: string;
}

const LooseResultSchema = z.union([RunOkSchema.extend({ records: z.array(z.unknown()) }), RunFailureSchema]);

/** Parse a recipe's raw result. Each record is parsed on its own, so one malformed item does not reject the run. */
export function parseRunResult(raw: unknown): { ok: true; result: RunResult; malformed: MalformedRecord[] } | { ok: false; detail: string } {
  const loose = LooseResultSchema.safeParse(raw);
  if (!loose.success) return { ok: false, detail: loose.error.message };
  if (loose.data.kind !== "ok") return { ok: true, result: loose.data, malformed: [] };
  const records: SourceRecord[] = [];
  const malformed: MalformedRecord[] = [];
  for (const item of loose.data.records) {
    const parsed = SourceRecordSchema.safeParse(item);
    if (parsed.success) {
      records.push(parsed.data);
      continue;
    }
    const target = isRecord(item) ? item["target"] : undefined;
    const id = RecordId.safeParse(isRecord(item) ? item["id"] : undefined);
    malformed.push({
      ...(id.success ? { id: id.data } : {}),
      ...(typeof target === "string" && target !== "" ? { target } : {}),
      message: id.success ? "not a record: a field has the wrong type, or is not one a record has" : "not a record: it needs an id from the site, as text",
    });
  }
  return { ok: true, result: { ...loose.data, records }, malformed };
}

export function isKeep(record: SourceRecord): record is KeepRecord {
  return "keep" in record;
}

export function isFailure(result: RunResult): result is RunFailure {
  return result.kind !== "ok";
}

/** A one-line reason for a failure, for a status line or a notice. */
export function failureDetail(failure: RunFailure): string {
  switch (failure.kind) {
    case "auth-required":
      return failure.reason;
    case "rate-limited":
      return failure.retryAfter === undefined ? "rate limited" : `retry after ${failure.retryAfter}`;
    case "blocked":
    case "changed":
    case "unreachable":
    case "gone":
    case "needs-review":
      return failure.detail;
  }
}

/** "This drop is real": an agent looked at the site and saw this many records. */
export interface AcceptDrop {
  /** Absent for a source without targets. */
  target?: string | undefined;
  /** The fewest records the read must return, so that a worse read than the one looked at is not accepted. */
  remaining: number;
}

/** Nothing was accepted, and nothing is stored. */
export type DropRefusal =
  | { kind: "no-such-part"; target: string | undefined; targets: string[] }
  | { kind: "fewer-than-seen"; returned: number; remaining: number };
