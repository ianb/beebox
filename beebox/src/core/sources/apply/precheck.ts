/**
 * Checks that turn an `ok` result into a failure before anything is stored:
 * the account rule, the `unchanged` rule, and the recipe's own bookkeeping.
 * What of the records to believe is `screen.ts`. A failure result is never
 * rewritten here. See plan:web-data-sources (Track A, rules 2, 3, 5 and 8).
 */

import { isFailure, isKeep, type RunFailure, type RunOk, type RunResult, type DropRefusal } from "../result.js";
import type { StoreState } from "../state.js";
import { screen, type ReadEvidence, type Screened, type ScreenInput } from "./screen.js";

export interface SourceDecl {
  returns: "recent" | "full-set";
  /** A date field of the record's data: a record past it that leaves has ended. */
  ends?: string;
  schemaHash: string;
  /** How many good reads in a row a record must be absent from before it is gone. */
  goneAfter: number;
  account?: string;
  /** Validation messages for one record's data under the source's schema; empty when valid. */
  validate: (data: unknown) => string[];
}

interface CheckInput {
  result: RunOk;
  decl: SourceDecl;
}

function changed(detail: string): RunFailure {
  return { kind: "changed", detail };
}

function accountCheck({ result, decl }: CheckInput): RunFailure | null {
  if (decl.account === undefined) return null;
  if (result.account === undefined) return changed("recipe did not report the account");
  if (result.account !== decl.account) return { kind: "auth-required", reason: "wrong-account", fixableBy: "person" };
  return null;
}

function unchangedCheck(state: StoreState, { decl }: CheckInput): RunFailure | null {
  const verified = state.meta.lastOk !== undefined && (decl.returns === "recent" || state.meta.lastComplete === true);
  return verified ? null : changed("unchanged with nothing verified");
}

function targetProblem(result: RunOk): string | null {
  if (result.coverage === "complete") return null;
  const { targets } = result.coverage;
  for (const record of result.records) {
    if (record.target === undefined) return `record ${record.id} names no target in a by-target result`;
    if (!(record.target in targets)) return `record ${record.id} names target ${record.target}, which the coverage does not list`;
    if (targets[record.target] !== "ok") return `record ${record.id} belongs to target ${record.target}, which the run reports as failed`;
  }
  return null;
}

/** A `keep` is the recipe's own claim about the store: a wrong one is a mistake in the recipe, not bad data. */
function keepProblem(state: StoreState, result: RunOk): string | null {
  const known = new Set(state.records.map((r) => r.id));
  const unknown = result.records.find((record) => isKeep(record) && !known.has(record.id));
  return unknown === undefined ? null : `keep for an id the store does not hold: ${unknown.id}`;
}

export interface PrecheckInput extends Omit<ScreenInput, "result"> {
  result: RunResult;
}

/** The result the store acts on: the recipe's own, or the failure a check replaced it with. `evidence` is absent when the recipe read nothing. */
export type Effective = Omit<Screened, "evidence" | "result"> & { result: RunResult; evidence?: ReadEvidence };

const NONE: ReadonlySet<string> = new Set();
const asIs = (result: RunResult): Effective => ({ result, setAside: NONE, acceptedGone: NONE, settled: false });

export function effectiveResult(state: StoreState, input: PrecheckInput): Effective | DropRefusal {
  const { result, decl } = input;
  if (isFailure(result)) return asIs(result);
  const check = { result, decl };
  const account = accountCheck(check);
  if (account !== null) return asIs(account);
  if (result.unchanged === true) return asIs(unchangedCheck(state, check) ?? result);
  const problem = keepProblem(state, result) ?? targetProblem(result);
  if (problem !== null) return asIs(changed(problem));
  return screen(state, { ...input, result });
}
