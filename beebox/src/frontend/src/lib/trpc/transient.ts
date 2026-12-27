/**
 * "The box did not answer" as a typed failure, and how long to keep asking.
 *
 * A deploy restarts the hub, and for about a minute nginx answers every request
 * with its own HTML 502 page. A box child that is down or restarting gets the
 * hub's JSON 502 instead. Neither body is a tRPC response, and before this the
 * batch link parsed nginx's page as JSON and showed the person
 * `Unexpected token '<', "<!DOCTYPE "... is not valid JSON` — an outage
 * disguised as a client bug, and with query retries off, a permanent one.
 *
 * So the transport decides, once, from the one thing only it can see: the HTTP
 * status. A 502/503/504 or a request that never reached a server becomes a
 * `BoxUnreachableError`, whose message is the sentence to show. The retry link
 * reads the class, never a message; the UI shows the message as-is.
 *
 * Status, not content-type: the hub's own 502 is JSON. And only these three —
 * a procedure's own failure never reaches here as a status (the stream link's
 * HTTP status is 200 once the server starts writing), and a 401 is handled in
 * `trpcFetch` before this runs.
 *
 * See `issues/closed/bugs/2026-09-09-deploy-restart-502-surfaces-as-json-parse-error.md`.
 */

import type { Operation, TRPCClientError, TRPCLink } from "@trpc/client";
import type { AnyRouter } from "@trpc/server";
import { observable, type Unsubscribable } from "@trpc/server/observable";
import { isRecord } from "@shared/is-record";

const BOX_UNREACHABLE_MESSAGE = "The box did not answer — it may be restarting. Try again in a moment.";

/** What a proxy answers when nothing behind it is serving. */
const GATEWAY_STATUSES = new Set([502, 503, 504]);

export class BoxUnreachableError extends Error {
  /** The gateway's status, or null when no response arrived at all. */
  readonly status: number | null;

  constructor({ status, cause }: { status: number | null; cause?: unknown }) {
    super(BOX_UNREACHABLE_MESSAGE, { cause });
    this.name = "BoxUnreachableError";
    this.status = status;
  }

  /** The transport fact behind the sentence, for supporting text. */
  get detail(): string {
    if (this.status !== null) return `HTTP ${this.status} from the gateway`;
    return this.cause instanceof Error ? this.cause.message : "no response";
  }
}

/**
 * A `TypeError` is how `fetch` reports a connection that failed — before the
 * response, or partway through its body. An abort is a `DOMException` and
 * passes through, because a cancelled query is not an outage.
 */
function asUnreachable(error: unknown): BoxUnreachableError | null {
  return error instanceof TypeError ? new BoxUnreachableError({ status: null, cause: error }) : null;
}

/**
 * The body, with a connection that breaks off partway turned into a
 * `BoxUnreachableError`. A batch streams each result as it resolves, so the
 * status can be a healthy 200 and the connection can still die before a slow
 * member's line arrives — a deploy kills the hub mid-flight. The batch link
 * rejects that member with the read error itself, so classifying it here is
 * enough for the retry link to see it. Members already delivered keep their
 * result; only the unfinished ones fail.
 */
function classifyBodyFailures(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (e) {
        controller.error(asUnreachable(e) ?? e);
        return;
      }
      if (chunk.done) controller.close();
      else controller.enqueue(chunk.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

const answerListeners = new Set<() => void>();

/**
 * Call `listener` each time `fetchFromBox` gets a response that is not a
 * gateway's: the box itself answered, so a request waiting out a retry delay
 * can go now (below). Returns the unsubscribe.
 */
export function onBoxAnswered(listener: () => void): () => void {
  answerListeners.add(listener);
  return () => { answerListeners.delete(listener); };
}

/** `fetch`, with an unreachable box turned into a `BoxUnreachableError`. */
export async function fetchFromBox(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (e) {
    const unreachable = asUnreachable(e);
    if (unreachable !== null) throw unreachable;
    throw e;
  }
  if (GATEWAY_STATUSES.has(response.status)) throw new BoxUnreachableError({ status: response.status });
  // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: a listener may subscribe another, and Set iteration would call the new entry in the same pass
  for (const listener of [...answerListeners]) listener();
  if (response.body === null) return response;
  const { status, statusText, headers } = response;
  return new Response(classifyBodyFailures(response.body), { status, statusText, headers });
}

/**
 * The `BoxUnreachableError` behind an error, if any: the error itself, or the
 * `cause` of the `TRPCClientError` the batch link wraps it in.
 */
export function unreachableCause(error: unknown): BoxUnreachableError | null {
  if (error instanceof BoxUnreachableError) return error;
  if (isRecord(error) && error["cause"] instanceof BoxUnreachableError) return error["cause"];
  return null;
}

/**
 * Whether an error is this transport's "the box did not answer" classification
 * — reused by the voice-staging queue (`lib/audio/voice-staging-queue.ts`) to
 * decide whether an upload op is worth retrying, the same test the retry link
 * applies to a query.
 */
export function isBoxUnreachable(error: unknown): boolean {
  return unreachableCause(error) !== null;
}

/**
 * The longest wait before each retry, in order. A production deploy keeps the
 * site down for about 160-190 s (the deploy page's measured windows), and a
 * request can land at its very start, so the schedule spans ~211 s before
 * giving up. Past that the person sees the message and nothing retries on a
 * timer — nothing retries forever.
 *
 * These are ceilings, not the usual wait: a retry goes as soon as the box
 * answers anything (below). Without that, a query that failed
 * during a restart waited out its 30 s step after the box was back, and a
 * menu that opened on it showed "Loading…" for a minute or more.
 */
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000];
/** How many retries follow the first attempt. */
export const MAX_RETRIES = RETRY_DELAYS_MS.length;

/** The wait before retry number `retry` (1-based). */
export function retryDelayMs(retry: number): number {
  return RETRY_DELAYS_MS[Math.min(retry, MAX_RETRIES) - 1] ?? 0;
}

/**
 * Whether the retry link tries an operation again.
 *
 * A query is a GET and idempotent by contract, so it always qualifies. A
 * mutation that hit a 502 *probably* never reached the app, but "probably" is
 * not a basis for replaying a send that mutates state — unless the caller has
 * said, per call, that THIS mutation is safe to replay: `voiceRecording.claim`
 * and `.fallBack` (`lib/trpc/index.ts`'s `idempotent: op.context["idempotent"]
 * === true`) apply one idempotent transition keyed by `(recordingId,
 * emissionId)`, so a retried call after an unanswered first attempt repeats
 * nothing — it either lands once or confirms the first attempt already did.
 * Every other mutation still fails with the same message and leaves the retry
 * to the person.
 */
export function shouldRetryOperation(
  { type, attempts, error, idempotent }: { type: string; attempts: number; error: unknown; idempotent: boolean },
): boolean {
  const retryable = type === "query" || (type === "mutation" && idempotent);
  return retryable && attempts <= MAX_RETRIES && unreachableCause(error) !== null;
}

// ## Retrying as soon as the box is back

/*
 * Retry a request the box did not answer, and retry it as soon as the box is
 * back rather than when its backoff step ends.
 *
 * tRPC's own `retryLink` waits a fixed delay per attempt. The schedule
 * (`retryDelayMs`, above) has to reach 30 s steps to span a deploy
 * without hammering the gateway, so a query that failed while the box was
 * restarting kept waiting up to 30 s after the box was serving again. A menu
 * opened during that wait showed "Loading…" for a minute or more.
 *
 * Here each wait is shared with `BoxRecovery`: it ends at its scheduled time or
 * the moment the box answers, whichever comes first. The box "answers" when any
 * request gets a response that is not a gateway's (`onBoxAnswered`), or when
 * the recovery probe, which runs only while some request is waiting, reaches
 * it. An early try that fails waits out the rest of its step (see
 * `boxRetryLink`), so the give-up point is unchanged.
 *
 * Subscriptions never reach this link (`wsLink` reconnects on its own), so it
 * does not carry tRPC's `lastEventId` resume.
 */

/**
 * The waits for retries, and the one probe that ends them early. Each instance
 * keeps its own waiters; the app has one (`box-recovery.ts`).
 */
export class BoxRecovery {
  private readonly waiters = new Set<() => void>();
  private readonly waitingListeners = new Set<() => void>();
  private readonly probe: () => Promise<boolean>;
  private readonly probeEveryMs: number;
  private probeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped by each start and stop, so a probe still out from an earlier loop does not continue it. */
  private probeLoop = 0;
  private probeRunning = false;

  /**
   * @param probe asks the box something cheap; true when it answered. Runs
   *   every `probeEveryMs` while at least one retry is waiting, never
   *   overlapping itself, and not at all otherwise.
   */
  constructor(opts: { probe: () => Promise<boolean>; probeEveryMs: number }) {
    this.probe = opts.probe;
    this.probeEveryMs = opts.probeEveryMs;
  }

  /** The box answered: every waiting retry goes now. */
  release(): void {
    const waiting = [...this.waiters];
    this.waiters.clear();
    this.stopProbe();
    for (const go of waiting) go();
  }

  /**
   * Call `go(false)` after `delayMs`, or `go(true)` sooner if the box answers
   * first. With `releasable: false` it is a plain timer: no early release, no
   * probe. Returns a cancel, after which `go` is never called.
   */
  wait(step: { delayMs: number; releasable: boolean }, go: (early: boolean) => void): () => void {
    const { delayMs, releasable } = step;
    let settled = false;
    const leave = (): void => {
      settled = true;
      clearTimeout(timer);
      if (!this.waiters.delete(release)) return;
      if (this.waiters.size === 0) this.stopProbe();
    };
    const finish = (early: boolean): void => {
      if (settled) return;
      leave();
      go(early);
    };
    const release = (): void => { finish(true); };
    const timer = setTimeout(() => { finish(false); }, delayMs);
    if (releasable) {
      this.waiters.add(release);
      this.startProbe();
      for (const listener of this.waitingListeners) listener();
    }
    return () => {
      if (!settled) leave();
    };
  }

  /** Call `listener` when a request starts to wait for the box, and now if one is waiting. Returns the unsubscribe. */
  onWaiting(listener: () => void): () => void {
    this.waitingListeners.add(listener);
    if (this.waiters.size > 0) listener();
    return () => { this.waitingListeners.delete(listener); };
  }

  /** How many retries are waiting. For tests. */
  get waiting(): number {
    return this.waiters.size;
  }

  /** Whether the probe loop is running. For tests. */
  get probing(): boolean {
    return this.probeRunning;
  }

  private startProbe(): void {
    if (this.probeRunning) return;
    this.probeRunning = true;
    this.probeLoop += 1;
    this.scheduleProbe(this.probeLoop);
  }

  private stopProbe(): void {
    this.probeRunning = false;
    this.probeLoop += 1;
    clearTimeout(this.probeTimer);
    this.probeTimer = undefined;
  }

  private scheduleProbe(loop: number): void {
    this.probeTimer = setTimeout(() => { void this.runProbe(loop); }, this.probeEveryMs);
  }

  private async runProbe(loop: number): Promise<void> {
    let answered = false;
    try {
      answered = await this.probe();
    } catch (_error) {
      // A probe that throws did not reach the box; the next one may.
    }
    // Stopped (released, or the last waiter left) while this probe was out.
    if (loop !== this.probeLoop) return;
    if (answered) {
      this.release();
      return;
    }
    this.scheduleProbe(loop);
  }
}

export interface BoxRetryLinkOptions {
  /** Whether to try `op` again after it failed `attempts` times with `error`. */
  retry: (opts: { op: Operation; attempts: number; error: TRPCClientError<AnyRouter> }) => boolean;
  /** The longest wait before retry number `attempts` (1-based). */
  retryDelayMs: (attempts: number) => number;
  recovery: BoxRecovery;
}

/** `retryLink`, with each wait cut short when the box answers (see the file header). */
export function boxRetryLink<TRouter extends AnyRouter>(opts: BoxRetryLinkOptions): TRPCLink<TRouter> {
  return () => ({ op, next }) => observable((observer) => {
    let current: Unsubscribable | undefined;
    let cancelWait: (() => void) | undefined;
    // `attempts` counts scheduled attempts. A try the box's answer sent early
    // keeps its step's number and carries the step's due time: if it fails too,
    // the op waits out the rest of that step with no second early release. So
    // a box that answers the probe while this request still gets a gateway
    // status costs at most one extra try per step, and the give-up time stays
    // the schedule's.
    const attempt = (attempts: number, stepDueAt?: number): void => {
      cancelWait = undefined;
      current = next(op).subscribe({
        next: (envelope) => { observer.next(envelope); },
        complete: () => { observer.complete(); },
        error: (error) => {
          if (!opts.retry({ op, attempts, error })) {
            observer.error(error);
            return;
          }
          if (stepDueAt !== undefined) {
            cancelWait = opts.recovery.wait({ delayMs: Math.max(0, stepDueAt - performance.now()), releasable: false }, () => { attempt(attempts + 1); });
            return;
          }
          const delayMs = opts.retryDelayMs(attempts);
          const dueAt = performance.now() + delayMs;
          cancelWait = opts.recovery.wait({ delayMs, releasable: true }, (early) => {
            if (early) attempt(attempts, dueAt);
            else attempt(attempts + 1);
          });
        },
      });
    };
    attempt(1);
    return () => {
      current?.unsubscribe();
      cancelWait?.();
    };
  });
}
