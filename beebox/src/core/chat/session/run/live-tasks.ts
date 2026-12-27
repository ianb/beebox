/**
 * The background tasks one chat run reports as live, and whether they still
 * look alive. The SDK's level signal says what is running but not that it is
 * making progress, so a hung task would otherwise hold its chat forever.
 */

import type { ChatBackendRun } from "../../../../services/claude-chat/core.js";
import { startAwakeTimeout } from "../../../../shared/awake-timeout.js";
import type { LiveTaskEntry } from "../messages.js";
import { createTaskRecorder, END_CAUSES, type EndCause } from "../ended-note.js";

export { END_CAUSES, maintenanceCause, type EndCause } from "../ended-note.js";

/**
 * How long a run with live tasks may produce no message before the registry
 * treats it as hung. A running tool reports `tool_progress`, so only a stuck
 * task or a long silent background shell goes this quiet.
 */
export const BACKGROUND_STALL_MS = 4 * 60 * 60 * 1000;

export interface LiveTasks {
  /** Reset in memory at a run's start: the CLI's set is per process, and a new run has no recorded end. */
  set(tasks: LiveTaskEntry[]): void;
  /** The SDK's level signal (the whole set each time): replace the set and keep the task record current. */
  observe(tasks: LiveTaskEntry[]): void;
  /** Record that the run produced a message, surfaced to consumers or not. */
  noteRunMessage(): void;
  /** The server is ending this run on purpose; `cause` (agent-facing) is what the next turn hears. */
  recordEnd(cause: EndCause | undefined): void;
  /** The run closed. With tasks live and no end recorded, it ended on its own. */
  closed(): void;
  /** The server ended the run and its close handler has not run: the run's input is closed and its note is not ready. */
  ending(): boolean;
  count(): number;
  /** The live set as last reported. */
  list(): readonly LiveTaskEntry[];
  isWorking(): boolean;
}

/** With `record`, the set is kept on disk for the next turn's run-ended note (`../ended-note.ts`). */
export function createLiveTasks(now: () => number, record?: { boxRoot: string; sessionId: () => string | null }): LiveTasks {
  const recorder = record === undefined ? undefined : createTaskRecorder(record.boxRoot, record.sessionId);
  let tasks: LiveTaskEntry[] = [];
  let lastRunMessageAt = now();
  let endRecorded = false;
  /** The cause and time given at `recordEnd`; the close reconciles the record against them. */
  let end: { cause: EndCause | undefined; at: Date } | null = null;
  const descriptions = (): string[] => tasks.map((task) => task.description);
  return {
    set(next) { tasks = next; endRecorded = false; end = null; },
    // Once an end is stamped, a task update still in flight must not overwrite the cause.
    observe(next) { tasks = next; if (!endRecorded) recorder?.observe(descriptions(), new Date(now())); },
    noteRunMessage() { lastRunMessageAt = now(); if (!endRecorded) recorder?.heartbeat(descriptions(), new Date(now())); },
    recordEnd(cause) {
      endRecorded = true;
      end = { cause, at: new Date(now()) };
      if (cause !== undefined && tasks.length > 0) recorder?.ended({ tasks: descriptions(), cause, now: end.at });
    },
    closed() {
      if (!endRecorded) {
        if (tasks.length > 0) recorder?.ended({ tasks: descriptions(), cause: END_CAUSES.processEnded, now: new Date(now()) });
      } else if (end?.cause !== undefined && tasks.length > 0) {
        // The tasks still live at the actual close keep the cause and time the
        // server ended the run with: a task registered after that choice (a
        // Codex sub-agent spawned by the running turn) is included; one that
        // settled before the close is not. With none live, a record stamped
        // at the end stays as it was.
        recorder?.ended({ tasks: descriptions(), cause: end.cause, now: new Date(now()), at: end.at });
      }
      tasks = [];
      endRecorded = false;
      end = null;
    },
    ending: () => endRecorded,
    count: () => tasks.length,
    list: () => tasks,
    isWorking: () => tasks.length > 0 && now() - lastRunMessageAt < BACKGROUND_STALL_MS,
  };
}

/** A harness that has not exited this long after its input closed is ended outright. */
const STOP_EXIT_GRACE_MS = 30_000;

/**
 * Close a run that is being thrown away, and end it outright when it stays:
 * closing only its input leaves the process and its commands to the harness.
 */
function closeOrAbort(run: ChatBackendRun, { graceMs, sessionId }: { graceMs: number; sessionId: string | null }): void {
  const deadline = startAwakeTimeout({
    timeoutMs: graceMs,
    periodMs: Math.min(graceMs, 5_000),
    onTimeout: () => {
      console.warn(`[ChatSession] Run ${sessionId ?? "new"} did not exit after its input closed; ending it`);
      void run.abort();
    },
  });
  void run.close().finally(() => { deadline.stop(); });
}

/**
 * End a run on purpose. With tasks live the process ends outright: on closed
 * input they would keep working, their Bash calls would come back as a user's
 * refusal, and the parent would report that refusal. The CLI tells the next
 * turn they did not finish; `cause` tells it why (`../ended-note.ts`).
 */
export function endRun(run: ChatBackendRun, { tasks, sessionId, cause, discard }: {
  tasks: LiveTasks;
  sessionId: string | null;
  cause?: EndCause | undefined;
  /** Set when the session is done with this run for good, so nothing waits for its turn to finish. */
  discard?: { graceMs: number | undefined };
}): void {
  tasks.recordEnd(cause);
  if (tasks.count() === 0) {
    if (discard === undefined) void run.close();
    else closeOrAbort(run, { graceMs: discard.graceMs ?? STOP_EXIT_GRACE_MS, sessionId });
    return;
  }
  console.warn(`[ChatSession] Ending run ${sessionId ?? "new"} with ${tasks.count()} live background task(s)${cause === undefined ? "" : `: ${cause.text}`}`);
  void run.abort();
}
