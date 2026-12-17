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
import { applyRun, type Applied, type SchemaRefusal } from "../apply/core.js";
import { loadSource, type DeclaredSource } from "../declare.js";
import { newStoreId } from "../position.js";
import type { LaunchRecipe, RecipeRequest } from "../recipe.js";
import { loadRecordSchema } from "../record-schemas.js";
import { isFailure, parseRunResult, type AcceptDrop, type DropRefusal } from "../result.js";
import type { StoreState } from "../state.js";
import { appendRunEntry, archiveStore, ensureStoreDir, loadStore, saveStore, STORE_FILES } from "../store/core.js";
import { cleanStore } from "../store/cleanup.js";
import { pruneLogs, pruneRecords } from "../store/history.js";
import type { SendNotice } from "../respond/deliver.js";
import { sessionState } from "../respond/session.js";
import { afterRun } from "./after.js";

type RunProblem =
  | { kind: "not-active"; status: string }
  | { kind: "already-running" }
  | { kind: "invalid-result"; detail: string }
  | { kind: "undeclared"; field: "schema" | "returns" }
  | { kind: "refused"; refusal: SchemaRefusal | DropRefusal }
  | { kind: "undelivered"; titles: string[] };

function refusalText(refusal: SchemaRefusal | DropRefusal): string {
  switch (refusal.kind) {
    case "schema-mismatch":
      return (
        `its schema changed and ${String(refusal.count)} stored record(s) do not match it (${refusal.messages.join("; ")}). ` +
        "Nothing was stored. Restore the schema, or run with --rebaseline to archive the old store and start again"
      );
    case "fewer-than-seen":
      return `this read returned ${String(refusal.returned)} record(s), fewer than the ${String(refusal.remaining)} given as --remaining. Nothing was stored. Look at the site again`;
    case "no-such-part":
      return refusal.targets.length === 0
        ? "it has no targets that were read this time; give --accept-drop with no name for a source without targets. Nothing was stored"
        : `--accept-drop must name one of the targets read this time (${refusal.targets.join(", ")}). Nothing was stored`;
  }
}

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
    case "refused":
      return refusalText(problem.refusal);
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

/** A record is gone after this many good reads in a row without it, unless its source card says otherwise. */
const GONE_AFTER = 2;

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
  /** Somebody looked at the site: this drop is real. */
  acceptDrop?: AcceptDrop;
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

export interface RunSourceOutcome extends Applied {
  source: DeclaredSource;
}

interface RequestInput {
  source: DeclaredSource;
  state: StoreState;
  recipe: string;
  /** A dry run: no remembered validators (so the recipe reads the page), and saved files go to a scratch directory. */
  scratchDir?: string;
  now: string;
}

function requestFor(boxRoot: string, { source, state, recipe, scratchDir, now }: RequestInput): RecipeRequest {
  // While a record may be gone, the next read must be a whole list. With validators the site may answer "unchanged",
  // and with its cursor a recipe may say so itself; neither would settle whether the record is there.
  const settling = state.records.some((r) => r.missing !== undefined && (r.target === undefined || state.meta.targets[r.target]?.unreportedSince === undefined));
  const known: Record<string, string | null> = {};
  for (const record of state.records) known[record.id] = record.fingerprint ?? null;
  return {
    boxRoot,
    source: source.name,
    recipe,
    params: source.fields.params ?? {},
    ...(state.meta.cursor === undefined || settling ? {} : { cursor: state.meta.cursor }),
    known,
    http: scratchDir === undefined && !settling ? (state.meta.http ?? {}) : {},
    filesDir: scratchDir ?? path.join(source.paths.storeDir, STORE_FILES.files),
    now,
  };
}

function required<T>(value: T | undefined, { source, field }: { source: DeclaredSource; field: "schema" | "returns" }): T {
  if (value === undefined) throw new SourceRunError(source.name, { kind: "undeclared", field });
  return value;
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
  const stored = await loadStore(storeDir);
  const state: StoreState = { ...stored, meta: { ...stored.meta, storeId: stored.meta.storeId ?? newStoreId() } };
  const scratchDir = opts.dryRun === true ? await fs.mkdtemp(path.join(os.tmpdir(), "bbx-source-dry-")) : undefined;
  let run;
  try {
    run = await opts.launch(requestFor(boxRoot, { source, state, recipe: opts.recipe ?? source.fields.recipe, now: opts.now, ...(scratchDir === undefined ? {} : { scratchDir }) }));
  } finally {
    if (scratchDir !== undefined) await fs.rm(scratchDir, { recursive: true, force: true });
  }
  const parsed = parseRunResult(run.result);
  if (!parsed.ok) throw new SourceRunError(source.name, { kind: "invalid-result", detail: parsed.detail });

  const schema = await loadRecordSchema(boxRoot, required(source.fields.schema ?? run.defaults.schema, { source, field: "schema" }));
  const decl = {
    returns: required(source.fields.returns ?? run.defaults.returns, { source, field: "returns" }),
    schemaHash: schema.hash,
    validate: schema.validate,
    goneAfter: source.fields["gone-after"] ?? GONE_AFTER,
    ...(source.fields.ends === undefined ? {} : { ends: source.fields.ends }),
    ...(source.fields.account === undefined ? {} : { account: source.fields.account }),
  };
  const applied = applyRun(state, { result: parsed.result, malformed: parsed.malformed, decl, now: opts.now, acceptDrop: opts.acceptDrop });
  if (!applied.ok) throw new SourceRunError(source.name, { kind: "refused", refusal: applied.error });

  const { changes, runEntry, result } = applied.value;
  const retention = { retention: source.retention, now: opts.now };
  const next: StoreState = {
    // Validators are remembered only when the run accepted everything it read: a rejected page, or a failed target's, must be read again.
    meta: { ...applied.value.state.meta, ...(run.http === undefined || isFailure(result) || runEntry.failedTargets !== undefined ? {} : { http: run.http }) },
    // A dry run keeps every record, so its evidence can name the ones this read dropped.
    records: opts.dryRun === true ? applied.value.state.records : pruneRecords(applied.value.state.records, { ...retention, retiredAt: (target) => (target === undefined ? undefined : applied.value.state.meta.targets[target]?.unreportedSince) }),
  };
  if (opts.dryRun === true) return { ...applied.value, source, state: next };
  await saveStore(storeDir, { state: next, changes, runEntry });
  await pruneLogs(storeDir, retention);
  const after = await afterRun(boxRoot, { source, result, meta: next.meta, now: opts.now, send: opts.send });
  // Last: a run that is stored gets its responses whatever happens to old files.
  await cleanStore(storeDir, { records: next.records, now: opts.now, archiveMs: source.retention.changes });
  if (after.undelivered.length > 0) throw new SourceRunError(source.name, { kind: "undelivered", titles: after.undelivered });
  return { ...applied.value, source, state: { meta: after.meta, records: next.records } };
}

/** Run one source. Throws `SourceRunError` when the run could not be carried out. */
export async function runSource(boxRoot: string, opts: RunSourceOptions): Promise<RunSourceOutcome | RunWaiting> {
  const source = await loadSource(boxRoot, opts.name);
  if (source.status !== "active" && source.status !== "building") throw new SourceRunError(source.name, { kind: "not-active", status: source.status });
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
