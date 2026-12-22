/**
 * Sends captured console lines to the box's client debug log, and keeps the
 * ones the box could not take.
 *
 * The lines worth most are written as the connection dies, which is when a
 * send fails. A batch the box never answered is kept, and goes out again when
 * the box next answers anything. A batch the box answered with an error is
 * dropped: it would be refused again.
 *
 * An in-app link can switch the page to another box, and a line belongs to the
 * box it was logged in. A line whose box is not the current one is kept until
 * the page is back there, and never sent anywhere else.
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

interface BoxLine {
  box: string;
  line: ForwardedLine;
}

export function createDebugLogForwarder(deps: {
  /** The box a submit made now would reach. */
  currentBox: () => string;
  /** `late` marks lines the box is getting well after they were logged. */
  submit: (batch: ForwardedLine[], opts: { late: boolean }) => Promise<unknown>;
  isUnreachable: (error: unknown) => boolean;
}): DebugLogForwarder {
  let fresh: BoxLine[] = [];
  let kept: BoxLine[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  function keep(lines: BoxLine[]): void {
    kept = [...kept, ...lines].slice(-MAX_KEPT);
  }

  /** Send the current box's lines; keep the others. */
  function send(lines: BoxLine[], opts: { late: boolean }): void {
    const box = deps.currentBox();
    keep(lines.filter((entry) => entry.box !== box));
    const ours = lines.filter((entry) => entry.box === box);
    for (let i = 0; i < ours.length; i += MAX_BATCH) {
      const batch = ours.slice(i, i + MAX_BATCH);
      deps.submit(batch.map((entry) => entry.line), opts).catch((error: unknown) => {
        // Never logged: a line about a failed log send would itself be sent.
        if (deps.isUnreachable(error)) keep(batch);
      });
    }
  }

  return {
    add: (line) => {
      fresh.push({ box: deps.currentBox(), line });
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
