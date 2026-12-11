/**
 * The record rules: what an `ok` run's record list does to the stored
 * records. A record leaves only inside a part of the site the run read. See
 * plan:web-data-sources (Track A, rules 4 to 10).
 */

import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../shared/is-record.js";
import { invariant } from "../../../shared/invariant.js";
import { isKeep, type ReadRecord, type RunOk, type SourceRecord } from "../result.js";
import type { ChangeBody, RunCounts, StoredRecord } from "../state.js";
import type { SourceDecl } from "./precheck.js";

export interface RecordsInput {
  result: RunOk;
  decl: SourceDecl;
  now: string;
  /** True when a new record of this target is stored without an `added` change. */
  isBaseline: (target: string | undefined) => boolean;
}

export interface RecordsOutcome {
  records: StoredRecord[];
  changes: ChangeBody[];
  counts: RunCounts;
  /** Active stored records inside the parts this run read, before it. */
  coveredBefore: number;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** True when the record's `ends` field is a time before `now`. A bare date ends when its day does. */
function hasEnded(data: unknown, { ends, now }: { ends: string | undefined; now: string }): boolean {
  if (ends === undefined || !isRecord(data)) return false;
  const value = data[ends];
  if (typeof value !== "string") return false;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return false;
  const end = DATE_ONLY.test(value) ? parsed + DAY_MS : parsed;
  return end < Date.parse(now);
}

function sameContent(prior: StoredRecord, incoming: ReadRecord): boolean {
  if (prior.fingerprint !== undefined && incoming.fingerprint !== undefined) return prior.fingerprint === incoming.fingerprint;
  return isDeepStrictEqual(prior.data, incoming.data);
}

function withTarget<T extends object>(body: T, target: string | undefined): T & { target?: string } {
  return target === undefined ? body : { ...body, target };
}

function stored(incoming: ReadRecord, times: { firstSeen: string; lastSeen: string }): StoredRecord {
  return { ...incoming, ...times };
}

class Pass {
  readonly changes: ChangeBody[] = [];
  readonly counts: RunCounts = { returned: 0, added: 0, changed: 0, gone: 0, ended: 0, reappeared: 0 };
  constructor(private readonly input: RecordsInput) {}

  /** A record the run returned. */
  seen(prior: StoredRecord | undefined, incoming: SourceRecord): StoredRecord {
    const { now } = this.input;
    this.counts.returned += 1;
    if (isKeep(incoming)) {
      invariant(prior !== undefined, `keep for an unknown id reached the record rules: ${incoming.id}`);
      if (prior.gone !== undefined) this.reappear(prior, prior.data);
      const { gone: _gone, offSince: _offSince, ...rest } = prior;
      // A `keep` may move the record to another target (the site regrouped it).
      return { ...rest, ...(incoming.target === undefined ? {} : { target: incoming.target }), lastSeen: now };
    }
    if (prior === undefined) {
      if (!this.input.isBaseline(incoming.target)) {
        this.counts.added += 1;
        this.changes.push(withTarget({ kind: "added", id: incoming.id, data: incoming.data }, incoming.target));
      }
      return stored(incoming, { firstSeen: now, lastSeen: now });
    }
    if (prior.gone !== undefined) this.reappear(prior, incoming.data);
    else if (!sameContent(prior, incoming)) {
      this.counts.changed += 1;
      this.changes.push(withTarget({ kind: "changed", id: prior.id, before: prior.data, after: incoming.data }, incoming.target));
    }
    return stored(incoming, { firstSeen: prior.firstSeen, lastSeen: now });
  }

  private reappear(prior: StoredRecord, data: unknown): void {
    this.counts.reappeared += 1;
    this.changes.push(withTarget({ kind: "returned", id: prior.id, data, before: prior.data }, prior.target));
  }

  /** True when this run read the part of the site the record belongs to. */
  private reads(prior: StoredRecord): boolean {
    const { coverage } = this.input.result;
    if (coverage === "complete") return true;
    return prior.target !== undefined && coverage.targets[prior.target] === "ok";
  }

  /** True when a record this run did not return has left: only a `full-set` list says so. */
  covers(prior: StoredRecord): boolean {
    return this.input.decl.returns !== "recent" && this.reads(prior);
  }

  /** A stored record the run did not return. */
  unseen(prior: StoredRecord): StoredRecord {
    const { decl, now } = this.input;
    if (prior.gone !== undefined) return prior;
    // A windowed list marks nothing gone; it notes the first read that no longer listed the record, for retention.
    if (decl.returns === "recent") return prior.offSince === undefined && this.reads(prior) ? { ...prior, offSince: now } : prior;
    if (!this.covers(prior)) return prior;
    const kind = hasEnded(prior.data, { ends: decl.ends, now }) ? "ended" : "gone";
    this.counts[kind] += 1;
    this.changes.push(withTarget({ kind, id: prior.id, data: prior.data }, prior.target));
    return { ...prior, gone: { at: now, kind } };
  }
}

export function applyRecords(priorRecords: StoredRecord[], input: RecordsInput): RecordsOutcome {
  const pass = new Pass(input);
  const incomingById = new Map(input.result.records.map((r) => [r.id, r]));
  const priorIds = new Set(priorRecords.map((r) => r.id));
  const coveredBefore = priorRecords.filter((r) => r.gone === undefined && pass.covers(r)).length;
  const records = priorRecords.map((prior) => {
    const incoming = incomingById.get(prior.id);
    return incoming === undefined ? pass.unseen(prior) : pass.seen(prior, incoming);
  });
  for (const incoming of input.result.records) {
    if (!priorIds.has(incoming.id)) records.push(pass.seen(undefined, incoming));
  }
  return { records, changes: pass.changes, counts: pass.counts, coveredBefore };
}
