/**
 * `applyRun`: what one run result does to a source's stored state. Pure: the
 * next state, the changes for the log and the run log's entry are a function
 * of the stored state, the result, the source's declaration and the time.
 * The file layer is `../store.ts`. See plan:web-data-sources (Track A).
 */

import { err, ok, type Result } from "../../../shared/result.js";
import { failureDetail, isFailure, type FailureKind, type RunFailure, type RunOk, type MalformedRecord, type RunResult, type Warning, type AcceptDrop, type DropRefusal } from "../result.js";
import type { Change, ChangeBody, Episode, RunEntry, StoreMeta, StoreState, TargetState } from "../state.js";
import { effectiveResult, type Effective, type SourceDecl } from "./precheck.js";
import { applyRecords } from "./records.js";
import type { ReadEvidence } from "./screen.js";

export interface ApplyInput {
  result: RunResult;
  decl: SourceDecl;
  /** ISO time of the run. */
  now: string;
  /** Returned items that are not records. */
  malformed?: readonly MalformedRecord[];
  acceptDrop?: AcceptDrop | undefined;
}

export interface Applied {
  state: StoreState;
  changes: Change[];
  runEntry: RunEntry;
  /** The result acted on: the recipe's, or the failure a check replaced it with. */
  result: RunResult;
  /** What the recipe itself returned; absent when it read nothing. */
  evidence?: ReadEvidence;
  /** How many records `acceptDrop` marked gone. Zero: the read no longer showed the drop. Absent without it, and when its part was not read or not believed. */
  accepted?: number;
}

/** The schema changed and stored records fail the new one. Nothing is stored. */
export interface SchemaRefusal {
  kind: "schema-mismatch";
  count: number;
  messages: string[];
}

function number(bodies: ChangeBody[], { meta, now }: { meta: StoreMeta; now: string }): { changes: Change[]; nextSeq: number } {
  const changes = bodies.map((body, i) => ({ ...body, seq: meta.nextSeq + i, at: now }));
  return { changes, nextSeq: meta.nextSeq + bodies.length };
}

/** Open an episode for `failure`, or keep the open one of the same kind. */
function failInto(episode: Episode | undefined, { failure, now }: { failure: RunFailure; now: string }): { episode: Episode; opened: boolean } {
  if (episode !== undefined && episode.failure.kind === failure.kind) return { episode: { ...episode, failure }, opened: false };
  return { episode: { failure, since: now }, opened: true };
}

function applyFailure(state: StoreState, { failure, now }: { failure: RunFailure; now: string }): Applied {
  const { episode, opened } = failInto(state.meta.episode, { failure, now });
  const detail = failureDetail(failure);
  const bodies: ChangeBody[] = opened ? [{ kind: "status", status: failure.kind, detail }] : [];
  const { changes, nextSeq } = number(bodies, { meta: state.meta, now });
  const meta: StoreMeta = { ...state.meta, nextSeq, lastAttempt: now, latest: failure, episode };
  return { state: { meta, records: state.records }, changes, runEntry: { at: now, kind: failure.kind, detail }, result: failure };
}

function checkSchemaEdit(state: StoreState, decl: SourceDecl): SchemaRefusal | null {
  if (state.meta.schemaHash === undefined || state.meta.schemaHash === decl.schemaHash) return null;
  const failing = state.records.map((r) => decl.validate(r.data)).filter((messages) => messages.length > 0);
  if (failing.length === 0) return null;
  return { kind: "schema-mismatch", count: failing.length, messages: failing.flat().slice(0, 3) };
}

interface TargetsOutcome {
  targets: Record<string, TargetState>;
  bodies: ChangeBody[];
  /** Targets read for the first time in an already baselined store. */
  fresh: Set<string>;
  failed: Record<string, FailureKind>;
}

function applyTargets(meta: StoreMeta, { result, now }: { result: RunOk; now: string }): TargetsOutcome {
  const out: TargetsOutcome = { targets: { ...meta.targets }, bodies: [], fresh: new Set(), failed: {} };
  if (result.coverage === "complete") return out;
  for (const [target, prior] of Object.entries(meta.targets)) {
    if (!(target in result.coverage.targets) && prior.unreportedSince === undefined) out.targets[target] = { ...prior, unreportedSince: now };
  }
  for (const [target, outcome] of Object.entries(result.coverage.targets)) {
    const prior: TargetState = meta.targets[target] ?? {};
    if (outcome === "ok") {
      if (prior.episode !== undefined) out.bodies.push({ kind: "status", status: "ok", target });
      if (prior.lastOk === undefined) {
        out.fresh.add(target);
        if (meta.baselined) out.bodies.push({ kind: "status", status: "baseline", target });
      }
      out.targets[target] = { lastOk: now };
      continue;
    }
    const { episode, opened } = failInto(prior.episode, { failure: outcome, now });
    if (opened) out.bodies.push({ kind: "status", status: outcome.kind, target, detail: failureDetail(outcome) });
    out.targets[target] = { ...(prior.lastOk === undefined ? {} : { lastOk: prior.lastOk }), episode };
    out.failed[target] = outcome.kind;
  }
  return out;
}

/** The warning that names the parts of an `ok` run that were not read. */
function partialWarning(failed: Record<string, FailureKind>): Warning[] {
  const names = Object.keys(failed);
  return names.length === 0 ? [] : [{ code: "partial", message: `not read this run: ${names.join(", ")}` }];
}

interface OkInput {
  result: RunOk;
  screened: Pick<Effective, "setAside" | "acceptedGone">;
  decl: SourceDecl;
  now: string;
}

function applyOk(state: StoreState, { result, screened, decl, now }: OkInput): Applied {
  const bodies: ChangeBody[] = [];
  if (state.meta.episode !== undefined) bodies.push({ kind: "status", status: "ok" });
  const { episode: _closed, ...rest } = state.meta;
  const base: StoreMeta = { ...rest, schemaHash: decl.schemaHash, lastAttempt: now, latest: { kind: "ok" }, lastOk: now };

  if (result.unchanged === true) {
    const { changes, nextSeq } = number(bodies, { meta: state.meta, now });
    const runEntry: RunEntry = { at: now, kind: "ok", unchanged: true };
    return { state: { meta: { ...base, nextSeq }, records: state.records }, changes, runEntry, result };
  }

  const sourceBaseline = !state.meta.baselined;
  if (sourceBaseline) bodies.push({ kind: "status", status: "baseline" });
  const targets = applyTargets(state.meta, { result, now });
  const isBaseline = (target: string | undefined): boolean => sourceBaseline || (target !== undefined && targets.fresh.has(target));
  const records = applyRecords(state.records, { result, decl, now, isBaseline, setAside: screened.setAside, acceptedGone: screened.acceptedGone });
  bodies.push(...targets.bodies, ...records.changes);

  const { changes, nextSeq } = number(bodies, { meta: state.meta, now });
  const meta: StoreMeta = {
    ...base,
    nextSeq,
    baselined: true,
    lastComplete: result.coverage === "complete",
    targets: targets.targets,
    ...(result.cursor === undefined ? {} : { cursor: result.cursor }),
  };
  const warnings = [...result.warnings, ...partialWarning(targets.failed)];
  const runEntry: RunEntry = {
    at: now,
    kind: "ok",
    counts: records.counts,
    ...(sourceBaseline ? { baseline: true as const } : {}),
    ...(Object.keys(targets.failed).length === 0 ? {} : { failedTargets: targets.failed }),
    ...(warnings.length === 0 ? {} : { warnings }),
  };
  return { state: { meta, records: records.records }, changes, runEntry, result };
}

/**
 * Apply one run result. A failure changes no record and opens an episode; an
 * `ok` result is first checked (account, `unchanged`, what of it to believe),
 * then the schema edit rule, then the record rules. Nothing is stored when a
 * schema edit fails stored records, or when a drop to accept is not the one
 * that was seen.
 */
export function applyRun(state: StoreState, input: ApplyInput): Result<Applied, SchemaRefusal | DropRefusal> {
  const { decl, now } = input;
  const effective = effectiveResult(state, { ...input, malformed: input.malformed ?? [] });
  if ("kind" in effective) return err(effective);
  const { result, evidence } = effective;
  const about = {
    ...(evidence === undefined ? {} : { evidence }),
    ...(effective.settled ? { accepted: effective.acceptedGone.size } : {}),
  };
  if (isFailure(result)) return ok({ ...applyFailure(state, { failure: result, now }), ...about });
  const refusal = checkSchemaEdit(state, decl);
  if (refusal !== null) return err(refusal);
  return ok({ ...applyOk(state, { result, screened: effective, decl, now }), ...about });
}
