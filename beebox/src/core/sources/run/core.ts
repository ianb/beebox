/**
 * One run of a source, end to end: read the card, launch the recipe, validate
 * its result, apply it to the store, and write the store. A site failure is a
 * recorded outcome; only a failure of the run's own machinery throws. See
 * plan:web-data-sources (Track C).
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { LockHeldError, withFileLock } from "../../../lib/file-lock.js";
import { applyRun } from "../apply/core.js";
import { loadSource, type DeclaredSource } from "../declare.js";
import type { LaunchRecipe, RecipeRequest } from "../recipe.js";
import { loadRecordSchema } from "../record-schemas.js";
import { isFailure, RunResultSchema, type RunResult } from "../result.js";
import type { Change, RunEntry, StoreState } from "../state.js";
import { appendRunEntry, archiveStore, ensureStoreDir, loadStore, saveStore, STORE_FILES } from "../store/core.js";
import { pruneLogs, pruneRecords } from "../store/history.js";
import type { SendNotice } from "../respond/deliver.js";
import { sessionState } from "../respond/session.js";
import { afterRun } from "./after.js";

type RunProblem =
  | { kind: "not-active"; status: string }
  | { kind: "already-running" }
  | { kind: "invalid-result"; detail: string }
  | { kind: "undeclared"; field: "schema" | "returns" }
  | { kind: "schema-edit"; count: number; messages: string[] }
  | { kind: "undelivered"; titles: string[] };

function problemText(problem: RunProblem): string {
  switch (problem.kind) {
    case "not-active":
      return `it is ${problem.status}; set operating: active on the card to run it again`;
    case "already-running":
      return "another run of it is in progress";
    case "invalid-result":
      return `the recipe returned an invalid result: ${problem.detail}`;
    case "undeclared":
      return `neither the card nor the recipe says its ${problem.field}; add ${problem.field}: to the card`;
    case "schema-edit":
      return (
        `its schema changed and ${problem.count} stored record(s) do not match it (${problem.messages.join("; ")}). ` +
        "Nothing was stored. Restore the schema, or run with --rebaseline to archive the old store and start again"
      );
    case "undelivered":
      return `the run was stored, but a notice reached no channel (${problem.titles.join("; ")}); the next run sends it again`;
  }
}

/** The run's own machinery failed. Exit 1; no site is blamed. */
export class SourceRunError extends Error {
  constructor(
    source: string,
    readonly problem: RunProblem,
  ) {
    super(`source "${source}" did not run: ${problemText(problem)}`);
    this.name = "SourceRunError";
  }
}

export interface RunSourceOptions {
  name: string;
  launch: LaunchRecipe;
  /** ISO time of the run. */
  now: string;
  /** Apply nothing; report the changes the result would make. */
  dryRun?: boolean;
  /** Run this recipe in place of the card's (a repair candidate). Dry run only. */
  recipe?: string;
  /** Archive the store first, so this run is a new baseline. */
  rebaseline?: boolean;
  /** Sends a notice for a failing episode; resolves to whether it reached the person. */
  send: SendNotice;
}

/** The run did not reach the recipe: another source of the same session is logged out and tried within the hour. */
export interface RunWaiting {
  waiting: string;
  source: DeclaredSource;
}

export function isWaiting(outcome: RunSourceOutcome | RunWaiting): outcome is RunWaiting {
  return "waiting" in outcome;
}

export interface RunSourceOutcome {
  source: DeclaredSource;
  result: RunResult;
  changes: Change[];
  runEntry: RunEntry;
  state: StoreState;
}

interface RequestInput {
  source: DeclaredSource;
  state: StoreState;
  recipe: string;
  /** A dry run: no remembered validators (so the recipe reads the page), and saved files go to a scratch directory. */
  scratchDir?: string;
}

function requestFor(boxRoot: string, { source, state, recipe, scratchDir }: RequestInput): RecipeRequest {
  const known: Record<string, string | null> = {};
  for (const record of state.records) known[record.id] = record.fingerprint ?? null;
  return {
    boxRoot,
    source: source.name,
    recipe,
    params: source.fields.params ?? {},
    ...(state.meta.cursor === undefined ? {} : { cursor: state.meta.cursor }),
    known,
    http: scratchDir === undefined ? (state.meta.http ?? {}) : {},
    filesDir: scratchDir ?? path.join(source.paths.storeDir, STORE_FILES.files),
  };
}

function required<T>(value: T | undefined, { source, field }: { source: DeclaredSource; field: "schema" | "returns" }): T {
  if (value === undefined) throw new SourceRunError(source.name, { kind: "undeclared", field });
  return value;
}

/**
 * Which records this run listed afresh: none after a failure or an
 * `unchanged` answer, else those of every target it read. A windowed source
 * forgets an old record only after a read that would have listed it.
 */
function enumeratedBy(result: RunResult): (target: string | undefined) => boolean {
  if (isFailure(result) || result.unchanged === true) return () => false;
  const { coverage } = result;
  if (coverage === "complete") return () => true;
  return (target) => target !== undefined && coverage.targets[target] === "ok";
}

async function runLocked(boxRoot: string, { source, opts }: { source: DeclaredSource; opts: RunSourceOptions }): Promise<RunSourceOutcome | RunWaiting> {
  const { storeDir } = source.paths;
  if (opts.dryRun !== true) {
    const early = await loadStore(storeDir);
    const session = await sessionState(boxRoot, { name: source.name, session: source.fields.session, now: opts.now, lastOk: early.meta.lastOk });
    if (session.wait) {
      const waiting = `waiting for login (session ${source.fields.session ?? ""})`;
      await appendRunEntry(storeDir, { at: opts.now, kind: "skipped", detail: waiting });
      return { waiting, source };
    }
  }
  if (opts.rebaseline === true && opts.dryRun !== true) await archiveStore(storeDir, opts.now);
  const state = await loadStore(storeDir);
  const scratchDir = opts.dryRun === true ? await fs.mkdtemp(path.join(os.tmpdir(), "bbx-source-dry-")) : undefined;
  let run;
  try {
    run = await opts.launch(requestFor(boxRoot, { source, state, recipe: opts.recipe ?? source.fields.recipe, ...(scratchDir === undefined ? {} : { scratchDir }) }));
  } finally {
    if (scratchDir !== undefined) await fs.rm(scratchDir, { recursive: true, force: true });
  }
  const parsed = RunResultSchema.safeParse(run.result);
  if (!parsed.success) throw new SourceRunError(source.name, { kind: "invalid-result", detail: parsed.error.message });

  const schema = await loadRecordSchema(boxRoot, required(source.fields.schema ?? run.defaults.schema, { source, field: "schema" }));
  const decl = {
    returns: required(source.fields.returns ?? run.defaults.returns, { source, field: "returns" }),
    schemaHash: schema.hash,
    validate: schema.validate,
    ...(source.fields.ends === undefined ? {} : { ends: source.fields.ends }),
    ...(source.fields.account === undefined ? {} : { account: source.fields.account }),
  };
  const applied = applyRun(state, { result: parsed.data, decl, now: opts.now });
  if (!applied.ok) throw new SourceRunError(source.name, { kind: "schema-edit", count: applied.error.count, messages: applied.error.messages });

  const { changes, runEntry, result } = applied.value;
  const retention = { retention: source.retention, now: opts.now };
  const next: StoreState = {
    // Validators are remembered only when the run accepted everything it read: a rejected page, or a failed target's, must be read again.
    meta: { ...applied.value.state.meta, ...(run.http === undefined || isFailure(result) || runEntry.failedTargets !== undefined ? {} : { http: run.http }) },
    records: pruneRecords(applied.value.state.records, {
      ...retention,
      returns: decl.returns,
      enumerated: enumeratedBy(result),
      retiredAt: (target) => (target === undefined ? undefined : applied.value.state.meta.targets[target]?.unreportedSince),
    }),
  };
  if (opts.dryRun === true) return { source, result, changes, runEntry, state: next };
  await saveStore(storeDir, { state: next, changes, runEntry });
  await pruneLogs(storeDir, retention);
  const after = await afterRun(boxRoot, { source, result, meta: next.meta, now: opts.now, send: opts.send });
  if (after.undelivered.length > 0) throw new SourceRunError(source.name, { kind: "undelivered", titles: after.undelivered });
  return { source, result, changes, runEntry, state: { meta: after.meta, records: next.records } };
}

/** Run one source. Throws `SourceRunError` when the run could not be carried out. */
export async function runSource(boxRoot: string, opts: RunSourceOptions): Promise<RunSourceOutcome | RunWaiting> {
  const source = await loadSource(boxRoot, opts.name);
  if (source.status !== "active") throw new SourceRunError(source.name, { kind: "not-active", status: source.status });
  await ensureStoreDir(source.paths.storeDir);
  try {
    return await withFileLock(
      { lockPath: path.join(source.paths.storeDir, "run"), metadata: { source: source.name }, waitMs: 0 },
      () => runLocked(boxRoot, { source, opts }),
    );
  } catch (e) {
    if (e instanceof LockHeldError) throw new SourceRunError(source.name, { kind: "already-running" });
    throw e;
  }
}
