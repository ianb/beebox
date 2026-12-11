/**
 * Checks that turn an `ok` result into a failure before anything is stored:
 * the account rule, the `unchanged` rule, and the shape of the record list.
 * A failure result is never rewritten here. See plan:web-data-sources
 * (Track A, rules 2, 3, 5 and 8).
 */

import { isFailure, isKeep, type RunFailure, type RunOk, type RunResult } from "../result.js";
import type { StoreState } from "../state.js";

export interface SourceDecl {
  returns: "recent" | "full-set";
  /** A date field of the record's data: a record past it that leaves has ended. */
  ends?: string;
  schemaHash: string;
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

/** How many validation messages a `changed` failure quotes. */
const MESSAGES_SHOWN = 3;

function dataProblem({ result, decl }: CheckInput): string | null {
  const messages: string[] = [];
  let invalid = 0;
  for (const record of result.records) {
    if (isKeep(record)) continue;
    const found = decl.validate(record.data);
    if (found.length === 0) continue;
    invalid += 1;
    for (const message of found) if (messages.length < MESSAGES_SHOWN) messages.push(`${record.id}: ${message}`);
  }
  return invalid === 0 ? null : `${invalid} record(s) do not match the schema: ${messages.join("; ")}`;
}

function shapeCheck(state: StoreState, input: CheckInput): RunFailure | null {
  const known = new Set(state.records.map((r) => r.id));
  const seen = new Set<string>();
  for (const record of input.result.records) {
    if (seen.has(record.id)) return changed(`record id ${record.id} returned twice`);
    seen.add(record.id);
    if (isKeep(record) && !known.has(record.id)) return changed(`keep for an id the store does not hold: ${record.id}`);
  }
  const problem = targetProblem(input.result) ?? dataProblem(input);
  return problem === null ? null : changed(problem);
}

/** The result the store acts on: the recipe's own, or the failure a check replaced it with. */
export function effectiveResult(state: StoreState, input: { result: RunResult; decl: SourceDecl }): RunResult {
  const { result, decl } = input;
  if (isFailure(result)) return result;
  const check = { result, decl };
  const account = accountCheck(check);
  if (account !== null) return account;
  if (result.unchanged === true) return unchangedCheck(state, check) ?? result;
  return shapeCheck(state, check) ?? result;
}
