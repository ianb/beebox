/**
 * bbx source changes <Name>: lines of a source's change log, as JSONL.
 * A plain read: it keeps no position. A scheduled watch uses
 * `bbx source watch`. See plan:web-data-sources (Track C).
 */

import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { CHANGE_KINDS, type ChangeKind } from "../../../core/sources/state.js";
import { readChanges } from "../../../core/sources/store/core.js";

export interface SourceChangesOptions {
  after?: string | undefined;
  kind: string[];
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

/** A non-negative decimal integer, or null. */
export function parsePosition(text: string): number | null {
  return /^\d+$/.test(text) ? Number(text) : null;
}

export async function runSourceChanges(boxRoot: string, { name, options }: { name: string; options: SourceChangesOptions }): Promise<number> {
  const kinds = parseKinds(options.kind);
  const after = options.after === undefined ? 0 : parsePosition(options.after);
  if (typeof kinds === "string" || after === null) {
    console.error(`Error: ${typeof kinds === "string" ? kinds : `--after takes a sequence number (got "${options.after ?? ""}")`}`);
    return 2;
  }
  try {
    const source = await loadSource(boxRoot, name);
    const { changes } = await readChanges(source.paths.storeDir, { after, kinds });
    for (const change of changes) console.log(JSON.stringify(change));
    return 0;
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
}
