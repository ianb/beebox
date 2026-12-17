/**
 * A source at a glance: its declaration and the state of its store, for
 * `bbx source list` and `status`, the dashboard's health row and the card
 * page. See plan:web-data-sources (Tracks C and E).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../shared/error-guards.js";
import type { SourceStatus } from "../../schemas/source/schema.js";
import { loadSource } from "./declare.js";
import { SOURCE_CARD_SUFFIX, SOURCES_DIR } from "./paths.js";
import { failureDetail, type FailureKind } from "./result.js";
import type { Episode, RunEntry } from "./state.js";
import { formatPosition } from "./position.js";
import { readersOf, type SourceReader } from "./readers.js";
import { loadStore, readChanges, readRuns } from "./store/core.js";

export interface Failing {
  kind: FailureKind;
  detail: string;
  since: string;
  /** When an agent was woken to repair it. */
  repairAt?: string;
  /** When it was answered: the person was told. Before 2026-12-17, also when an agent was woken. */
  notifiedAt?: string;
}

export interface SourceSummary {
  name: string;
  cardRel: string;
  status: SourceStatus;
  statusReason?: string;
  recipe: string;
  session?: string;
  onDemand: boolean;
  /** The latest run's result kind; absent before the first run. */
  latest?: "ok" | FailureKind;
  lastOk?: string;
  lastAttempt?: string;
  /** The open episode: the source as a whole is failing. */
  failing?: Failing;
  /** Per target. `unreportedSince`: the recipe stopped reading it then; its records are kept. */
  targets: Record<string, { lastOk?: string; failing?: Failing; unreportedSince?: string }>;
  /** `missing`: those of the active ones that the last good read did not return. */
  counts: { active: number; missing: number; gone: number };
  /** The position at the end of the change log (`position.ts`): where a new reader starts to read only what comes next. */
  position: string;
  /** The schedules that read it; see `readers.ts` for what is not known. */
  readers: SourceReader[];
  /** The latest runs, newest first. */
  runs: RunEntry[];
}

const RUNS_SHOWN = 10;

function failingOf(episode: Episode | undefined): { failing?: Failing } {
  if (episode === undefined) return {};
  const failing: Failing = { kind: episode.failure.kind, detail: failureDetail(episode.failure), since: episode.since };
  if (episode.repairAt !== undefined) failing.repairAt = episode.repairAt;
  if (episode.notifiedAt !== undefined) failing.notifiedAt = episode.notifiedAt;
  return { failing };
}

export async function summarizeSource(boxRoot: string, name: string): Promise<SourceSummary> {
  const source = await loadSource(boxRoot, name);
  const { meta, records } = await loadStore(source.paths.storeDir);
  const targets: SourceSummary["targets"] = {};
  for (const [target, state] of Object.entries(meta.targets)) {
    targets[target] = state.unreportedSince === undefined
      ? { ...(state.lastOk === undefined ? {} : { lastOk: state.lastOk }), ...failingOf(state.episode) }
      : { ...(state.lastOk === undefined ? {} : { lastOk: state.lastOk }), unreportedSince: state.unreportedSince };
  }
  const gone = records.filter((r) => r.gone !== undefined).length;
  const { fields } = source;
  const { changes, oldestSeq } = await readChanges(source.paths.storeDir, {});
  const log = { storeId: meta.storeId, end: Math.max(meta.nextSeq - 1, changes.at(-1)?.seq ?? 0), oldestSeq };
  return {
    name,
    cardRel: source.paths.cardRel,
    status: source.status,
    ...(fields["operating-reason"] === undefined ? {} : { statusReason: fields["operating-reason"] }),
    recipe: fields.recipe,
    ...(fields.session === undefined ? {} : { session: fields.session }),
    onDemand: fields["on-demand"] === true,
    ...(meta.latest === undefined ? {} : { latest: meta.latest.kind }),
    ...(meta.lastOk === undefined ? {} : { lastOk: meta.lastOk }),
    ...(meta.lastAttempt === undefined ? {} : { lastAttempt: meta.lastAttempt }),
    ...failingOf(meta.episode),
    targets,
    counts: { active: records.length - gone, missing: records.filter((r) => r.missing !== undefined).length, gone },
    position: formatPosition({ storeId: meta.storeId, seq: log.end }),
    readers: await readersOf(boxRoot, { source: name, log, changes }),
    runs: (await readRuns(source.paths.storeDir)).slice(-RUNS_SHOWN).toReversed(),
  };
}

/** The names of the box's sources, sorted. */
export async function listSourceNames(boxRoot: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(path.join(boxRoot, SOURCES_DIR));
    return entries.filter((entry) => entry.endsWith(SOURCE_CARD_SUFFIX)).map((entry) => entry.slice(0, -SOURCE_CARD_SUFFIX.length)).toSorted();
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
}
