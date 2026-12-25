/** Times taken on a busy machine measure the machine. A timed run waits here for it to be quiet. */

import { loadavg } from "node:os";

/** A run counts as timed when the one-minute load average is under this at its start. */
const BUSY_LOAD = 8;
const LOOK_AGAIN_MS = 5000;

export interface Machine {
  load: () => number;
  sleep: (ms: number) => Promise<void>;
  say: (line: string) => void;
}

export const THIS_MACHINE: Machine = {
  load: () => loadavg()[0] ?? 0,
  sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
  say: (line) => { console.log(line); },
};

/**
 * A wait that shares one allowance across the invocation: a machine that stays
 * busy costs `limitMs` once, and not once a run. The promise is true when the
 * machine is quiet.
 */
export function createQuietWait(limitMs: number, machine: Machine): () => Promise<boolean> {
  let left = limitMs;
  return async () => {
    if (machine.load() >= BUSY_LOAD && left > 0) {
      machine.say(`waiting up to ${String(Math.ceil(left / 1000))}s for the load to fall under ${String(BUSY_LOAD)}; it is ${machine.load().toFixed(1)}`);
    }
    while (machine.load() >= BUSY_LOAD) {
      if (left <= 0) {
        machine.say(`the load is still ${machine.load().toFixed(1)}; this run is not timed`);
        return false;
      }
      await machine.sleep(LOOK_AGAIN_MS);
      left -= LOOK_AGAIN_MS;
    }
    return true;
  };
}
