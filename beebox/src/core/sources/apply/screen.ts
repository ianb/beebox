/**
 * What of a run to believe, decided before any record is stored. A part of
 * the site (a target, or the whole source when it has none) with a bad item
 * keeps its good ones; a part that is mostly bad, or that lost more than half
 * of its records at once, is failed and its stored records stand. Pure. See
 * plan:source-runs-and-readers (Tracks C and D).
 */

import { isDeepStrictEqual } from "node:util";
import { isKeep, type AcceptDrop, type DropRefusal, type MalformedRecord, type ReadRecord, type RunFailure, type RunOk, type SourceRecord, type Warning } from "../result.js";
import type { StoredRecord, StoreState } from "../state.js";
import { hasEnded } from "./ended.js";
import type { SourceDecl } from "./precheck.js";

export interface ScreenInput {
  result: RunOk;
  malformed: readonly MalformedRecord[];
  decl: SourceDecl;
  now: string;
  acceptDrop?: AcceptDrop | undefined;
}

/** What the recipe returned, before these rules: for judging a repaired recipe. */
export interface ReadEvidence {
  /** Current records of the parts the recipe says it read that it did not return. */
  absent: string[];
  /** Records not used, with why. */
  bad: { id: string; why: string }[];
}

export interface Screened {
  /** The result to apply: bad records out, failed parts marked. A `RunFailure` when the whole source is one failed part. */
  result: RunOk | RunFailure;
  /** Stored ids that came back bad: the stored record is left exactly as it is. */
  setAside: ReadonlySet<string>;
  /** Stored ids whose absence is accepted: gone now, not after another read. */
  acceptedGone: ReadonlySet<string>;
  /** The part named by `acceptDrop` was read and stands, with or without a drop left to accept. */
  settled: boolean;
  evidence: ReadEvidence;
}

const NO_ID = "(no id)";
/** A part with fewer current records than this is outside the drop rule: one of two leaving is ordinary. */
const DROP_MIN = 4;
/** How many messages a failure or warning quotes. */
const MESSAGES_SHOWN = 3;

interface Bad {
  id: string;
  target: string | undefined;
  why: string;
  invalid: boolean;
}

interface Sorted {
  good: SourceRecord[];
  bad: Bad[];
  warnings: Warning[];
}

const describe = (bad: readonly Bad[]): string => bad.slice(0, MESSAGES_SHOWN).map((b) => `${b.id}: ${b.why}`).join("; ");

function badText(bad: readonly Bad[]): string {
  const allInvalid = bad.every((b) => b.invalid);
  if (allInvalid) return `${String(bad.length)} record(s) do not match the schema: ${describe(bad)}`;
  return bad.length === 1 && bad[0] !== undefined ? `record ${bad[0].id} ${bad[0].why}` : `${String(bad.length)} record(s) cannot be used: ${describe(bad)}`;
}

function sameRead(a: SourceRecord, b: SourceRecord): boolean {
  if (isKeep(a) || isKeep(b)) return isKeep(a) && isKeep(b);
  const content = ({ target: _target, ...rest }: ReadRecord): Omit<ReadRecord, "target"> => rest;
  return isDeepStrictEqual(content(a), content(b));
}

/** Split the returned records into usable and bad. */
function sortRecords({ result, malformed, decl }: ScreenInput): Sorted {
  const byId = new Map<string, SourceRecord[]>();
  for (const record of result.records) byId.set(record.id, [...(byId.get(record.id) ?? []), record]);
  const out: Sorted = { good: [], bad: malformed.map((m) => ({ id: m.id ?? NO_ID, target: m.target, why: m.message, invalid: true })), warnings: [] };
  let repeated = 0;
  for (const [id, same] of byId) {
    const [first, ...others] = same;
    if (first === undefined) continue;
    if (others.some((other) => !sameRead(first, other))) {
      out.bad.push({ id, target: first.target, why: "returned twice", invalid: false });
      continue;
    }
    repeated += others.length;
    const messages = isKeep(first) ? [] : decl.validate(first.data);
    if (messages.length > 0) out.bad.push({ id, target: first.target, why: messages.join("; "), invalid: true });
    else out.good.push(first);
  }
  if (repeated > 0) out.warnings.push({ code: "repeated-records", message: `${String(repeated)} record(s) returned more than once, with the same content` });
  return out;
}

interface Part {
  /** Undefined: the whole source. */
  target: string | undefined;
  good: SourceRecord[];
  bad: Bad[];
  /** Its current stored records. */
  prior: StoredRecord[];
  /** It has been read before. */
  known: boolean;
}

function partsOf(state: StoreState, { result, sorted }: { result: RunOk; sorted: Sorted }): Part[] {
  const current = state.records.filter((r) => r.gone === undefined);
  if (result.coverage === "complete") return [{ target: undefined, good: sorted.good, bad: sorted.bad, prior: current, known: state.meta.baselined }];
  return Object.entries(result.coverage.targets).filter(([, outcome]) => outcome === "ok").map(([target]) => ({
    target,
    good: sorted.good.filter((r) => r.target === target),
    bad: sorted.bad.filter((b) => b.target === target),
    prior: current.filter((r) => r.target === target),
    known: state.meta.targets[target]?.lastOk !== undefined,
  }));
}

/** A part keeps its good records when no more than a tenth are bad, or only one is. */
function tooManyBad({ good, bad }: Pick<Part, "good" | "bad">): boolean {
  if (bad.length === 0) return false;
  return good.length === 0 || bad.length > Math.max(1, Math.floor((good.length + bad.length) / 10));
}

class Screen {
  private readonly sorted: Sorted;
  private readonly failed = new Map<string | undefined, RunFailure>();
  private readonly acceptedGone = new Set<string>();

  constructor(private readonly state: StoreState, private readonly input: ScreenInput) {
    this.sorted = sortRecords(input);
  }

  /** The part's current records this read did not return. A sighting in another part counts only while that part is believed. */
  private absentOf(part: Part): StoredRecord[] {
    const seen = new Set([...this.sorted.good, ...this.sorted.bad].filter((r) => r.target === part.target || !this.failed.has(r.target)).map((r) => r.id));
    return part.prior.filter((r) => !seen.has(r.id));
  }

  /** The records whose absence needs a reason: not those whose own date has passed. */
  private unexplained(records: StoredRecord[]): StoredRecord[] {
    const { decl, now } = this.input;
    return records.filter((r) => !hasEnded(r.data, { ends: decl.ends, now }));
  }

  private dropped(part: Part): RunFailure | null {
    // Items roll off a `recent` list: a record missing from it means nothing.
    if (this.input.decl.returns !== "full-set" || !part.known) return null;
    const before = this.unexplained(part.prior).length;
    const absent = this.unexplained(this.absentOf(part)).length;
    if (before < DROP_MIN || absent * 2 <= before) return null;
    return { kind: "needs-review", detail: `${String(absent)} of ${String(before)} records are not in this read` };
  }

  /** Apply the rules to each part; a refusal when the drop to accept is not the one that was seen. */
  private judge(parts: Part[]): DropRefusal | null {
    const { acceptDrop } = this.input;
    const named = acceptDrop === undefined ? undefined : parts.find((part) => part.target === acceptDrop.target);
    if (acceptDrop !== undefined && named === undefined) return { kind: "no-such-part", target: acceptDrop.target, targets: parts.flatMap((part) => part.target ?? []) };
    for (const part of parts) if (tooManyBad(part)) this.failed.set(part.target, { kind: "changed", detail: badText(part.bad) });
    // A part that fails takes its sightings of the others' records with it, which can show a drop in one already judged.
    for (let before = -1; before !== this.failed.size;) {
      before = this.failed.size;
      for (const part of parts) {
        if (part === named || this.failed.has(part.target)) continue;
        const drop = this.dropped(part);
        if (drop !== null) this.failed.set(part.target, drop);
      }
    }
    if (acceptDrop === undefined || named === undefined || this.failed.has(named.target) || this.dropped(named) === null) return null;
    if (named.good.length < acceptDrop.remaining) return { kind: "fewer-than-seen", returned: named.good.length, remaining: acceptDrop.remaining };
    // One seen in a part that failed is not accepted as gone: nobody can say.
    const seen = new Set([...this.sorted.good, ...this.sorted.bad].map((r) => r.id));
    for (const record of this.absentOf(named)) if (!seen.has(record.id)) this.acceptedGone.add(record.id);
    return null;
  }

  /** Ids seen only in a part that failed: nobody can say whether their own part still lists them. */
  private seenOnlyInFailed(): string[] {
    const all = [...this.sorted.good, ...this.sorted.bad];
    const believed = new Set(all.filter((r) => !this.failed.has(r.target)).map((r) => r.id));
    return all.filter((r) => this.failed.has(r.target) && !believed.has(r.id)).map((r) => r.id);
  }

  /** The good records of the parts that stand. A record a failed part holds is not moved out of it by another part. */
  private standing(warnings: Warning[]): SourceRecord[] {
    const held = new Set(this.state.records.filter((r) => r.target !== undefined && this.failed.has(r.target)).map((r) => r.id));
    const standing = this.sorted.good.filter((r) => r.target === undefined || !this.failed.has(r.target));
    const kept = standing.filter((r) => !held.has(r.id));
    if (kept.length < standing.length) warnings.push({ code: "held-elsewhere", message: `${String(standing.length - kept.length)} record(s) left out: a part that could not be trusted this time holds them` });
    return kept;
  }

  run(): Screened | DropRefusal {
    const { result } = this.input;
    const parts = partsOf(this.state, { result, sorted: this.sorted });
    const refusal = this.judge(parts);
    if (refusal !== null) return refusal;
    const { bad } = this.sorted;
    const evidence: ReadEvidence = { absent: parts.flatMap((part) => this.absentOf(part)).filter((r) => r.offSince === undefined).map((r) => r.id), bad: bad.map(({ id, why }) => ({ id, why })) };
    const { acceptDrop } = this.input;
    const settled = acceptDrop !== undefined && !this.failed.has(acceptDrop.target);
    const rest = { setAside: new Set([...bad.map((b) => b.id), ...this.seenOnlyInFailed()]), acceptedGone: this.acceptedGone, settled, evidence };
    const whole = this.failed.get(undefined);
    if (whole !== undefined) return { result: whole, ...rest };
    // Malformed records that name no part of a source with targets: nobody can say which part to fail.
    const homeless = result.coverage === "complete" ? [] : bad.filter((b) => b.target === undefined);
    if (tooManyBad({ good: this.sorted.good, bad: homeless })) return { result: { kind: "changed", detail: badText(homeless) }, ...rest, settled: false };

    const warnings = [...result.warnings, ...this.sorted.warnings];
    const contained = bad.filter((b) => b.target === undefined || !this.failed.has(b.target));
    if (contained.length > 0) warnings.push({ code: "bad-records", message: `${badText(contained)}; what was stored for them stands` });
    const records = this.standing(warnings);
    if (this.failed.size === 0 || result.coverage === "complete") return { result: { ...result, records, warnings }, ...rest };
    // The recipe did not know a part would be refused. Its cursor would skip what that part must read again, and
    // `finished` would end the source.
    const { cursor: _cursor, finished: _finished, ...unfinished } = result;
    const targets = { ...result.coverage.targets };
    for (const [target, failure] of this.failed) if (target !== undefined) targets[target] = failure;
    return { result: { ...unfinished, records, warnings, coverage: { targets } }, ...rest };
  }
}

export function screen(state: StoreState, input: ScreenInput): Screened | DropRefusal {
  return new Screen(state, input).run();
}
