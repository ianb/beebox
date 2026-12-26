/**
 * Per-session "since my last reply" anchor for the `bbx chat whats-changed`
 * command. After each completed chat turn the session records the git HEAD it
 * left the box at; the command diffs `marker.head..HEAD` (committed) plus the
 * current working tree (uncommitted) to tell the agent what changed in the box
 * — and, scoped by `--card`, in the open companion card — since it last spoke.
 *
 * Stored one file per session at `.beebox/chat-turn-marker/<id>.json`.
 * Writes are synchronous (the recording path awaits HEAD then writes before
 * the queue drains, so the next turn can't race ahead of the marker) and all
 * reads degrade to `null` rather than throwing — a missing/corrupt marker just
 * means "first turn", which the command handles with a labeled fallback.
 *
 * The marker also holds the files a turn changed that Bee Box could not commit
 * (`session/run/leftovers.ts`), until the next turn's snapshot names them.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import { getHeadSha } from "../../lib/git-range.js";
import { changedFiles } from "../../lib/git/core/operations.js";
import { errorMessage } from "../../shared/error-guards.js";
import { escapeXmlAttr } from "../../shared/self-note.js";

const MARKER_DIR = ".beebox/chat-turn-marker";

const markerSchema = z.object({
  /** Full git HEAD sha the box was left at when the turn completed. */
  head: z.string(),
  /** ISO timestamp the marker was recorded. */
  time: z.string(),
  /** Box-relative files still to be named to the agent, each with why it is not committed. */
  left: z.array(z.object({ path: z.string(), reason: z.string() })).optional(),
});
export type TurnMarker = z.infer<typeof markerSchema>;
export type LeftFile = NonNullable<TurnMarker["left"]>[number];

/** Filename-safe per-session marker path. Session ids are uuids in practice;
 *  the replace is belt-and-suspenders against a stray path separator. */
function markerPath(boxRoot: string, sessionId: string): string {
  const safe = sessionId.replace(/[^\w-]/g, "_");
  return path.join(boxRoot, MARKER_DIR, `${safe}.json`);
}

/**
 * Record a session's turn-completion marker. Synchronous so the caller can
 * write it before draining the message queue without an intervening await.
 * Throws on I/O failure — the caller guards with try/catch and proceeds.
 */
export function recordTurnMarker(
  boxRoot: string,
  { sessionId, head, time }: { sessionId: string; head: string; time: string },
): void {
  const left = loadTurnMarker(boxRoot, sessionId)?.left;
  writeMarker(boxRoot, { sessionId, marker: { head, time, ...(left === undefined ? {} : { left }) } });
}

function writeMarker(boxRoot: string, { sessionId, marker }: { sessionId: string; marker: TurnMarker }): void {
  const file = markerPath(boxRoot, sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(marker));
}

function setLeft(boxRoot: string, { sessionId, left }: { sessionId: string; left: LeftFile[] }): void {
  try {
    const marker = loadTurnMarker(boxRoot, sessionId);
    if (marker === null) {
      if (left.length > 0) console.warn(`[chat-turn-marker] ${sessionId} has no marker, so its agent will not hear of: ${left.map((file) => file.path).join(", ")}`);
      return;
    }
    const { left: _replaced, ...rest } = marker;
    writeMarker(boxRoot, { sessionId, marker: left.length === 0 ? rest : { ...rest, left } });
  } catch (e) {
    console.warn(`[chat-turn-marker] Failed to record uncommitted files: ${errorMessage(e)}`);
  }
}

/** Add files for the next turn to hear about; a newer reason replaces an older one. */
export function noteLeftFiles(boxRoot: string, { sessionId, left }: { sessionId: string; left: LeftFile[] }): void {
  if (left.length === 0) return;
  const named = new Set(left.map((file) => file.path));
  const waiting = (loadTurnMarker(boxRoot, sessionId)?.left ?? []).filter((file) => !named.has(file.path));
  setLeft(boxRoot, { sessionId, left: [...waiting, ...left] });
}

/**
 * The `<uncommitted>` snapshot element, or "" when nothing is waiting or every
 * file has since been committed. `named` removes the files it read, once the
 * turn that carries the element is dispatched.
 */
export async function pendingLeftFiles(boxRoot: string, sessionId: string | null): Promise<{ element: string; named: () => void }> {
  const left = sessionId === null ? [] : loadTurnMarker(boxRoot, sessionId)?.left ?? [];
  if (sessionId === null || left.length === 0) return { element: "", named: () => {} };
  const named = (): void => {
    const read = new Set(left.map((file) => JSON.stringify(file)));
    setLeft(boxRoot, { sessionId, left: (loadTurnMarker(boxRoot, sessionId)?.left ?? []).filter((file) => !read.has(JSON.stringify(file))) });
  };
  let still = left;
  try {
    const changed = new Set(await changedFiles(boxRoot, left.map((file) => file.path)));
    still = left.filter((file) => changed.has(file.path));
  } catch (e) {
    // A send must not fail on this; naming a file that is already committed does no harm.
    console.warn(`[chat-turn-marker] Could not check which files are still uncommitted: ${errorMessage(e)}`);
  }
  if (still.length === 0) return { element: "", named };
  const lines = still.map((file) => `- ${escapeXmlAttr(file.path)}: ${escapeXmlAttr(file.reason)}`);
  return { element: `<uncommitted>\nYou changed these files in an earlier turn and they are not committed:\n${lines.join("\n")}\n</uncommitted>`, named };
}

/**
 * Resolve the current HEAD and record it as `sessionId`'s marker. Awaited by
 * the session before its queue drains so the next turn can't race ahead. A
 * no-op when there are no commits to anchor to; failures are logged and
 * swallowed (the command's marker-absent fallback covers a missing marker).
 */
export async function recordTurnMarkerForSession(boxRoot: string, sessionId: string): Promise<void> {
  try {
    const head = await getHeadSha(boxRoot);
    if (head === null) return;
    recordTurnMarker(boxRoot, { sessionId, head, time: new Date().toISOString() });
  } catch (e) {
    console.warn(`[chat-turn-marker] Failed to record marker: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Load a session's turn marker, or null if absent / unreadable / malformed. */
export function loadTurnMarker(boxRoot: string, sessionId: string): TurnMarker | null {
  try {
    const file = markerPath(boxRoot, sessionId);
    if (!fs.existsSync(file)) return null;
    return markerSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf-8"))).data ?? null;
  } catch (_e) {
    return null;
  }
}
