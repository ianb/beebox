/**
 * The app's one `BoxRecovery` (`./transient.ts`), and what uses it outside the
 * tRPC links: a plain fetch that waits for the box as a query does, and the
 * fact that something is waiting, for a view that has nothing to show yet.
 */

import { useEffect, useState } from "react";
import { getApiBase } from "../../api-core.js";
import { withMobileAuth } from "../mobile-auth";
import { BoxRecovery, fetchFromBox, isBoxUnreachable, MAX_RETRIES, onBoxAnswered, retryDelayMs } from "./transient";

/** How often the recovery probe asks whether the box is back, while a retry waits. */
const RECOVERY_PROBE_MS = 2_000;
/** A probe that has not answered by then gives way to the next one. */
const RECOVERY_PROBE_DEADLINE_MS = 5_000;

/**
 * The waits of every retrying request, ended together when the box answers
 * (`./transient.ts`). The probe is the box's cheapest route,
 * `HEAD api/keepalive`: through a production hub it also starts a stopped box.
 * Any other request the box answers ends the waits too.
 */
export const boxRecovery = new BoxRecovery({
  probeEveryMs: RECOVERY_PROBE_MS,
  probe: async () => {
    try {
      await fetchFromBox(`${getApiBase()}/keepalive`, withMobileAuth({ method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(RECOVERY_PROBE_DEADLINE_MS) }));
      return true;
    } catch (_error) {
      // The gateway answered for it, nothing did, or it ran past its deadline: still down.
      return false;
    }
  },
});
onBoxAnswered(() => { boxRecovery.release(); });

/** Wait as `BoxRecovery.wait` does; resolves true when the box's answer ended the wait. Rejects on abort. */
function pause(recovery: BoxRecovery, { delayMs, releasable, signal }: { delayMs: number; releasable: boolean; signal: AbortSignal }): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => { cancel(); reject(signal.reason); };
    const cancel = recovery.wait({ delayMs, releasable }, (early) => {
      signal.removeEventListener("abort", onAbort);
      resolve(early);
    });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Run a request, and run it again while the box does not answer: the schedule,
 * the early try when the box is back, and the give-up point of `boxRetryLink`.
 * For a request that is safe to repeat and does not go through tRPC.
 */
export async function untilBoxAnswers<T>(run: () => Promise<T>, { signal, recovery }: { signal: AbortSignal; recovery: BoxRecovery }): Promise<T> {
  // Set while an early try is out: when its step was due. Failing, it waits out the rest.
  let stepDueAt: number | null = null;
  for (let attempts = 1; ;) {
    try {
      return await run();
    } catch (error) {
      if (signal.aborted || attempts > MAX_RETRIES || !isBoxUnreachable(error)) throw error;
    }
    const dueAt: number = stepDueAt ?? performance.now() + retryDelayMs(attempts);
    const early = await pause(recovery, { delayMs: Math.max(0, dueAt - performance.now()), releasable: stepDueAt === null, signal });
    stepDueAt = early ? dueAt : null;
    if (!early) attempts += 1;
  }
}

/** True while requests wait for a box that does not answer: from the first wait until the box answers anything. */
export function useBoxNotAnswering(): boolean {
  const [notAnswering, setNotAnswering] = useState(false);
  useEffect(() => {
    const stopWaiting = boxRecovery.onWaiting(() => { setNotAnswering(true); });
    const stopAnswered = onBoxAnswered(() => { setNotAnswering(false); });
    return () => { stopWaiting(); stopAnswered(); };
  }, []);
  return notAnswering;
}
