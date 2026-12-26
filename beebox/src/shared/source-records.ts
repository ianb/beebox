/**
 * Reading a source's records from a view. A view gets source cards through
 * its dependency globs (`_config/sources/*.source.card`) and calls
 * `readSourceRecords(card, readFile)` for each; it never names the store's
 * files, so the store's layout can change without touching a view. Runs in
 * the browser and in `bbx view check`, so it depends on nothing. See
 * plan:web-data-sources (Track C).
 */

export const SOURCE_MARKS = ["seen", "dismissed", "starred"] as const;
export type SourceMark = (typeof SOURCE_MARKS)[number];

export interface SourceViewRecord {
  id: string;
  data: unknown;
  target?: string;
  /** The site's own time for the record. */
  at?: string;
  firstSeen: string;
  lastSeen: string;
  /** The last good read did not return it: it may have left. Gone records are not here. */
  missingSince?: string;
  /** The person's marks on the record. */
  marks: SourceMark[];
}

export interface SourceRecordsRead {
  /** Current records: on the site at the last successful read, or only just missing from it (`missingSince`). Records that left are omitted. */
  records: SourceViewRecord[];
  /** When the source was last read successfully; null before the first read. */
  asOf: string | null;
  /** The latest run's result kind (`ok`, `auth-required`, ...); null before the first run. */
  latest: string | null;
  /** Set while the source is failing: what kind, and since when. */
  failing: { kind: string; since: string } | null;
  /**
   * For a source that reads several targets: each target's last successful
   * read, and its failure while it is failing. A record's `target` names its
   * entry. A target can be failing while `asOf` is fresh.
   */
  targets: Record<string, { asOf: string | null; failing: { kind: string; since: string } | null }>;
}

type ReadFile = (path: string) => Promise<string>;

const MARK_NAMES: readonly string[] = SOURCE_MARKS;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMark(value: unknown): value is SourceMark {
  return typeof value === "string" && MARK_NAMES.includes(value);
}

/** Each line of JSONL text that parses to an object; other lines are skipped. */
function jsonLines(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value: unknown = JSON.parse(line);
      if (isObject(value)) out.push(value);
    } catch (_e) {
      // A torn or hand-edited line: the other lines still count.
    }
  }
  return out;
}

function foldMarks(text: string): Map<string, Set<SourceMark>> {
  const marks = new Map<string, Set<SourceMark>>();
  for (const line of jsonLines(text)) {
    const { id, mark } = line;
    if (typeof id !== "string" || !isMark(mark)) continue;
    const set = marks.get(id) ?? new Set<SourceMark>();
    if (line["clear"] === true) set.delete(mark);
    else set.add(mark);
    marks.set(id, set);
  }
  return marks;
}

function toRecord(line: Record<string, unknown>, marks: Map<string, Set<SourceMark>>): SourceViewRecord | null {
  const { id, firstSeen, lastSeen, target, at, missing } = line;
  if (typeof id !== "string" || typeof firstSeen !== "string" || typeof lastSeen !== "string" || line["gone"] !== undefined) return null;
  return {
    id,
    data: line["data"],
    ...(typeof target === "string" ? { target } : {}),
    ...(typeof at === "string" ? { at } : {}),
    firstSeen,
    lastSeen,
    ...(isObject(missing) && typeof missing["since"] === "string" ? { missingSince: missing["since"] } : {}),
    marks: [...(marks.get(id) ?? [])],
  };
}

/** The reader's "no such file": HTTP 404 in the app, `ENOENT` under `bbx view check`. */
function isMissing(e: unknown): boolean {
  return isObject(e) && (e["status"] === 404 || e["code"] === "ENOENT");
}

/**
 * A file's text, or "" when the file does not exist yet (a source that has
 * not run, a source with no marks). Any other read failure rejects: a view
 * must not show "no records, read just now" because a read failed.
 */
async function textOrEmpty(readFile: ReadFile, path: string): Promise<string> {
  try {
    return await readFile(path);
  } catch (e) {
    if (isMissing(e)) return "";
    throw e;
  }
}

function failingOf(episode: unknown): { kind: string; since: string } | null {
  const failure = isObject(episode) ? episode["failure"] : undefined;
  return isObject(episode) && isObject(failure) && typeof failure["kind"] === "string" && typeof episode["since"] === "string"
    ? { kind: failure["kind"], since: episode["since"] }
    : null;
}

function targetsOf(meta: Record<string, unknown>): SourceRecordsRead["targets"] {
  const out: SourceRecordsRead["targets"] = {};
  const targets = meta["targets"];
  if (!isObject(targets)) return out;
  for (const [name, state] of Object.entries(targets)) {
    // A target the recipe no longer reads is history: its records stay, and it is not a part of the source to report on.
    if (!isObject(state) || state["unreportedSince"] !== undefined) continue;
    out[name] = { asOf: typeof state["lastOk"] === "string" ? state["lastOk"] : null, failing: failingOf(state["episode"]) };
  }
  return out;
}

/** Targets the recipe stopped reading (`unreportedSince` in the state file). */
function retiredTargets(text: string): Set<string> {
  const out = new Set<string>();
  let meta: unknown = null;
  try {
    meta = text === "" ? null : JSON.parse(text);
  } catch (_e) {
    // A state file mid-write: no target is known to be retired.
  }
  const targets = isObject(meta) ? meta["targets"] : undefined;
  if (!isObject(targets)) return out;
  for (const [name, state] of Object.entries(targets)) if (isObject(state) && state["unreportedSince"] !== undefined) out.add(name);
  return out;
}

function stateOf(text: string): Pick<SourceRecordsRead, "asOf" | "latest" | "failing" | "targets"> {
  let meta: unknown = null;
  try {
    meta = text === "" ? null : JSON.parse(text);
  } catch (_e) {
    // A state file mid-write: treat the source as not yet read.
  }
  if (!isObject(meta)) return { asOf: null, latest: null, failing: null, targets: {} };
  const latest = isObject(meta["latest"]) && typeof meta["latest"]["kind"] === "string" ? meta["latest"]["kind"] : null;
  return { asOf: typeof meta["lastOk"] === "string" ? meta["lastOk"] : null, latest, failing: failingOf(meta["episode"]), targets: targetsOf(meta) };
}

/**
 * The current records of the source whose card is `card`, with each record's
 * marks, and how fresh they are. `readFile` is the view's own `readFile` prop.
 */
export async function readSourceRecords(card: { path: string }, readFile: ReadFile): Promise<SourceRecordsRead> {
  const attach = card.path.replace(/\.source\.card$/, ".attach");
  const [recordsText, stateText, marksText] = await Promise.all([
    textOrEmpty(readFile, `${attach}/data/records.jsonl`),
    textOrEmpty(readFile, `${attach}/data/state.json`),
    textOrEmpty(readFile, `${attach}/marks.jsonl`),
  ]);
  const marks = foldMarks(marksText);
  const state = stateOf(stateText);
  const retired = retiredTargets(stateText);
  const records = jsonLines(recordsText).flatMap((line) => {
    const record = toRecord(line, marks);
    // A record of a target the recipe no longer reads is history, not a current record.
    return record === null || (record.target !== undefined && retired.has(record.target)) ? [] : [record];
  });
  return { records, ...state };
}
