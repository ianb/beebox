/**
 * A position: how far a reader got in a source's change log, written
 * `<store id>:<seq>`. A reader saves it as it is and gives it back; it does
 * not look inside. The store id names one numbering of changes, so a position
 * from a store that was since rebuilt, or from another source, is noticed
 * and not used to skip changes. See plan:source-runs-and-readers (Track A).
 */

import { randomBytes } from "node:crypto";
import { assertNever } from "../../shared/invariant.js";

export interface Position {
  /** Absent on a position written before stores had ids: a bare sequence number. */
  storeId?: string | undefined;
  seq: number;
}

/** What a position is compared with: the change log as it is now. */
export interface LogExtent {
  storeId?: string | undefined;
  /** The last sequence number given out; 0 before the first. */
  end: number;
  /** The oldest change still kept; null when the log is empty. */
  oldestSeq: number | null;
}

/** Why a reader does not get exactly the changes after its position. */
export type PositionGap =
  | { kind: "other-store" }
  | { kind: "ahead" }
  | { kind: "pruned"; from: number; to: number };

export interface ResolvedPosition {
  /** Pass the changes with a greater `seq`. */
  after: number;
  gap: PositionGap | null;
}

export function newStoreId(): string {
  return randomBytes(4).toString("hex");
}

export function formatPosition({ storeId, seq }: Position): string {
  return storeId === undefined ? String(seq) : `${storeId}:${String(seq)}`;
}

/** A position, or null for text that is not one. */
export function parsePosition(text: string): Position | null {
  const match = /^(?:([\da-f]{8}):)?(\d+)$/.exec(text.trim());
  if (match === null) return null;
  return { ...(match[1] === undefined ? {} : { storeId: match[1] }), seq: Number(match[2]) };
}

/**
 * Where reading goes on from. A position that does not belong to this log
 * gives every change still kept: a reader may see a change twice, and does
 * not miss one without being told.
 */
export function resolvePosition(position: Position, log: LogExtent): ResolvedPosition {
  if (position.storeId !== undefined && position.storeId !== log.storeId) return { after: 0, gap: { kind: "other-store" } };
  if (position.seq > log.end) return { after: 0, gap: { kind: "ahead" } };
  const firstKept = log.oldestSeq ?? log.end + 1;
  if (firstKept > position.seq + 1) return { after: position.seq, gap: { kind: "pruned", from: position.seq + 1, to: firstKept - 1 } };
  return { after: position.seq, gap: null };
}

/** The gap in one line, for the reader named in `who` ("this watch"). */
export function gapText(gap: PositionGap, { source, who }: { source: string; who: string }): string {
  switch (gap.kind) {
    case "other-store":
      return `source ${source}: the position ${who} kept belongs to another store (this one was rebuilt, or the position is another source's); every change still kept is passed, so some may repeat`;
    case "ahead":
      return `source ${source}: the position ${who} kept is past the end of the change log (an older store was restored, or the position is another source's); every change still kept is passed, so some may repeat`;
    case "pruned":
      return `source ${source}: changes ${String(gap.from)} to ${String(gap.to)} were pruned before ${who} read them`;
    default:
      return assertNever(gap);
  }
}
