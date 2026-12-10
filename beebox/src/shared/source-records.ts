/**
 * Reading a source's records from a view. A view gets source cards through
 * its dependency globs (`_config/sources/*.source.card`) and calls
 * `readSourceRecords(card, readFile)` for each; it never names the store's
 * files, so the store's layout can change without touching a view. Runs in
 * the browser and in `bbx view check`, so it depends on nothing. See
 * plan:web-data-sources (Track C).
 */

export type SourceMark = "seen" | "dismissed" | "starred";

export interface SourceViewRecord {
  id: string;
  data: unknown;
  target?: string;
  /** The site's own time for the record. */
  at?: string;
  firstSeen: string;
  lastSeen: string;
  /** The person's marks on the record. */
  marks: SourceMark[];
}

export interface SourceRecordsRead {
  /** Records on the site at the last successful read; records that left are omitted. */
  records: SourceViewRecord[];
  /** When the source was last read successfully; null before the first read. */
  asOf: string | null;
  /** The latest run's result kind (`ok`, `auth-required`, ...); null before the first run. */
  latest: string | null;
  /** Set while the source is failing: what kind, and since when. */
  failing: { kind: string; since: string } | null;
}

type ReadFile = (path: string) => Promise<string>;

const MARK_NAMES: readonly string[] = ["seen", "dismissed", "starred"];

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
  const { id, firstSeen, lastSeen, target, at } = line;
  if (typeof id !== "string" || typeof firstSeen !== "string" || typeof lastSeen !== "string" || line["gone"] !== undefined) return null;
  return {
    id,
    data: line["data"],
    ...(typeof target === "string" ? { target } : {}),
    ...(typeof at === "string" ? { at } : {}),
    firstSeen,
    lastSeen,
    marks: [...(marks.get(id) ?? [])],
  };
}

/** A file's text, or "" when the file does not exist yet (a source that has not run, a source with no marks). */
async function textOrEmpty(readFile: ReadFile, path: string): Promise<string> {
  try {
    return await readFile(path);
  } catch (_e) {
    // The view file reader rejects for a missing file; an unread source is an empty one.
    return "";
  }
}

function stateOf(text: string): Pick<SourceRecordsRead, "asOf" | "latest" | "failing"> {
  let meta: unknown = null;
  try {
    meta = text === "" ? null : JSON.parse(text);
  } catch (_e) {
    // A state file mid-write: treat the source as not yet read.
  }
  if (!isObject(meta)) return { asOf: null, latest: null, failing: null };
  const latest = isObject(meta["latest"]) && typeof meta["latest"]["kind"] === "string" ? meta["latest"]["kind"] : null;
  const episode = meta["episode"];
  const failure = isObject(episode) ? episode["failure"] : undefined;
  const failing = isObject(episode) && isObject(failure) && typeof failure["kind"] === "string" && typeof episode["since"] === "string"
    ? { kind: failure["kind"], since: episode["since"] }
    : null;
  return { asOf: typeof meta["lastOk"] === "string" ? meta["lastOk"] : null, latest, failing };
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
  const records = jsonLines(recordsText).flatMap((line) => {
    const record = toRecord(line, marks);
    return record === null ? [] : [record];
  });
  return { records, ...stateOf(stateText) };
}
