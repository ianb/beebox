/** The theme check's worker loop: jobs shared by several browser sessions, each failed attempt retried once. */
import { jobKey, ThemeCheckError, type ThemeJob } from "./theme-check-run.js";

/** The run's results would mix two states of the source, so no job can be retried or trusted. */
export class ThemeCheckStopError extends ThemeCheckError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ThemeCheckStopError";
  }
}

/** At this many jobs that failed twice, the browser or the server is down, not one page. */
const MAX_UNCHECKED = 3;

export interface JobPoolResult {
  misses: number;
  /** `jobKey` of each job with a miss or that could not be checked. */
  failed: string[];
  /** How many jobs failed twice. Each also counts as a miss. */
  unchecked: number;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Run `jobs` on `workers` sessions. A job that throws runs again in a new
 * session; if that throws too it is reported, counted as a miss, and the pass
 * goes on in another new session, so one slow page load does not discard the other jobs' results.
 * A `ThemeCheckStopError` ends the pass at once, and so does the third unchecked job.
 */
export async function runJobPool<S extends { close(): Promise<void> }>(jobs: readonly ThemeJob[], { workers, open, check, report }: {
  workers: number;
  /** A new session. `label` is unique in the run. */
  open: (label: string) => S;
  /** Returns the job's misses. `index` is the job's place in `jobs`. */
  check: (session: S, options: { job: ThemeJob; index: number }) => Promise<number>;
  report: (line: string) => void;
}): Promise<JobPoolResult> {
  const result: JobPoolResult = { misses: 0, failed: [], unchecked: 0 };
  let next = 0;
  let stopped = false;
  const isStopped = (): boolean => stopped;

  async function work(worker: number): Promise<void> {
    let sessions = 0;
    let session: S | null = null;
    const attempt = async (index: number, job: ThemeJob): Promise<void> => {
      if (session === null) {
        sessions++;
        session = open(sessions === 1 ? String(worker) : `${String(worker)}-${String(sessions)}`);
      }
      const found = await check(session, { job, index });
      result.misses += found;
      if (found > 0) result.failed.push(jobKey(job));
    };
    /** After a failure the session may be dead, or no longer at the viewport it was set to. */
    const discard = async (): Promise<void> => {
      const old = session;
      session = null;
      await old?.close();
    };
    try {
      while (!isStopped()) {
        const index = next++;
        const job = jobs[index];
        if (job === undefined) break;
        try {
          await attempt(index, job);
          continue;
        } catch (error) {
          if (error instanceof ThemeCheckStopError || isStopped()) throw error;
          report(`retrying once in a new browser session: ${reason(error)}\n`);
        }
        await discard();
        // Another worker can end the pass during the close.
        if (isStopped()) break;
        try {
          await attempt(index, job);
        } catch (error) {
          if (error instanceof ThemeCheckStopError || isStopped()) throw error;
          result.unchecked++;
          result.misses++;
          result.failed.push(jobKey(job));
          report(`NOT CHECKED, failed twice: ${job.c.system}-${job.c.systemStock}+${job.c.card}-${job.c.cardStock} ${job.kind} ${job.screen.name}: ${reason(error)}\n`);
          if (result.unchecked >= MAX_UNCHECKED) {
            throw new ThemeCheckError(`${String(MAX_UNCHECKED)} jobs could not be checked; the last: ${reason(error)}`, { cause: error });
          }
          await discard();
        }
      }
    } catch (error) {
      stopped = true;
      throw error;
    } finally {
      await discard();
    }
  }

  const settled = await Promise.allSettled(Array.from({ length: Math.min(workers, jobs.length) }, (_, i) => work(i + 1)));
  // A stop explains the errors other workers hit because of it.
  const errors = settled.filter((s) => s.status === "rejected");
  const error = errors.find((s) => s.reason instanceof ThemeCheckStopError) ?? errors[0];
  if (error !== undefined) throw error.reason;
  return result;
}
