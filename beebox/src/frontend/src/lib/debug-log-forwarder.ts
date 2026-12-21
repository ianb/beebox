/**
 * Sends captured console lines to the box's client debug log, and keeps the
 * ones the box could not take.
 *
 * The lines worth most are written as the connection dies, which is when a
 * send fails. A batch the box never answered is kept, and goes out again when
 * the box next answers anything. A batch the box answered with an error is
 * dropped: it would be refused again.
 */

export interface ForwardedLine {
  level: "log" | "warn" | "error" | "info";
  message: string;
  /** When it was logged. */
  at: string;
}

/** Mirrors `debugLog.submit`'s cap (`trpc/routers/debug-log.ts`): a longer batch is rejected whole. */
const MAX_BATCH = 100;
/** Lines kept while the box is away. Past it the oldest go. */
const MAX_KEPT = 100;
/** Lines logged together are sent together. */
const FLUSH_DELAY_MS = 500;

export interface DebugLogForwarder {
  add: (line: ForwardedLine) => void;
  /** The box is reachable: send what was kept. */
  boxAnswered: () => void;
}

export function createDebugLogForwarder(deps: {
  /** `late` marks lines the box is getting well after they were logged. */
  submit: (batch: ForwardedLine[], opts: { late: boolean }) => Promise<unknown>;
  isUnreachable: (error: unknown) => boolean;
}): DebugLogForwarder {
  let fresh: ForwardedLine[] = [];
  let kept: ForwardedLine[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  function send(lines: ForwardedLine[], opts: { late: boolean }): void {
    for (let i = 0; i < lines.length; i += MAX_BATCH) {
      const batch = lines.slice(i, i + MAX_BATCH);
      deps.submit(batch, opts).catch((error: unknown) => {
        // Never logged: a line about a failed log send would itself be sent.
        if (deps.isUnreachable(error)) kept = [...kept, ...batch].slice(-MAX_KEPT);
      });
    }
  }

  return {
    add: (line) => {
      fresh.push(line);
      timer ??= setTimeout(() => {
        timer = null;
        const lines = fresh;
        fresh = [];
        send(lines, { late: false });
      }, FLUSH_DELAY_MS);
    },
    boxAnswered: () => {
      if (kept.length === 0) return;
      const lines = kept;
      kept = [];
      send(lines, { late: true });
    },
  };
}
