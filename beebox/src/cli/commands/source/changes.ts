/**
 * bbx source changes <Name>: lines of a source's change log, as JSONL.
 * It keeps no position: it prints the one to save, and a reader that is not a
 * schedule saves it with what it made and gives it back as `--after`. A
 * schedule uses `bbx source watch`. See plan:web-data-sources (Track C) and
 * plan:source-runs-and-readers (Track A).
 */

import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { CHANGE_KINDS, type ChangeKind } from "../../../core/sources/state.js";
import { formatPosition, gapText, parsePosition, resolvePosition } from "../../../core/sources/position.js";
import { loadStore, readChanges } from "../../../core/sources/store/core.js";

export interface SourceChangesOptions {
  after?: string | undefined;
  kind: string[];
  json?: boolean | undefined;
}

const KIND_NAMES: ReadonlySet<string> = new Set(CHANGE_KINDS);

function isChangeKind(value: string): value is ChangeKind {
  return KIND_NAMES.has(value);
}

/** The validated kinds, or a usage message. */
export function parseKinds(kinds: readonly string[]): ChangeKind[] | string {
  const out: ChangeKind[] = [];
  for (const kind of kinds) {
    if (!isChangeKind(kind)) return `--kind must be one of ${CHANGE_KINDS.join(", ")} (got "${kind}")`;
    out.push(kind);
  }
  return out;
}

/**
 * The changes after the caller's position. stdout holds only the change
 * lines; the position to save goes to stderr, with why it did not fit the log
 * when it did not. `--json` gives all three as one object, for a script.
 */
export async function runSourceChanges(boxRoot: string, { name, options }: { name: string; options: SourceChangesOptions }): Promise<number> {
  const kinds = parseKinds(options.kind);
  const from = options.after === undefined ? { seq: 0 } : parsePosition(options.after);
  if (typeof kinds === "string" || from === null) {
    console.error(`Error: ${typeof kinds === "string" ? kinds : `--after takes a position, as this command prints it (got "${options.after ?? ""}")`}`);
    return 2;
  }
  let source;
  try {
    source = await loadSource(boxRoot, name);
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
  const { meta } = await loadStore(source.paths.storeDir);
  const all = await readChanges(source.paths.storeDir, {});
  const end = Math.max(meta.nextSeq - 1, all.changes.at(-1)?.seq ?? 0);
  const { after, gap } = resolvePosition(from, { storeId: meta.storeId, end, oldestSeq: all.oldestSeq });
  const changes = all.changes.filter((change) => change.seq > after && (kinds.length === 0 || kinds.includes(change.kind)));
  const position = formatPosition({ storeId: meta.storeId, seq: end });
  // Reading from the beginning asks for whatever is kept; only a saved position can have missed something.
  const missed = gap === null || options.after === undefined || from.seq === 0 ? null : gapText(gap, { source: name, who: "this reader" });
  if (options.json === true) {
    console.log(JSON.stringify({ position, gap: missed, changes }));
    return 0;
  }
  for (const change of changes) console.log(JSON.stringify(change));
  if (missed !== null) console.error(missed);
  console.error(`position: ${position}`);
  return 0;
}
