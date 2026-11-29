/**
 * The box's memory state, read from its cgroup (v2), for `bbx figure run`.
 *
 * A box above `memory.high` is throttled, not killed, so a large headless
 * render can stall every process in the box. The run reads this before it
 * starts and while it runs. Every ancestor cgroup with a numeric `memory.high`
 * counts (the box's own unit and the shared `beebox-boxes.slice`); the one with
 * the least headroom decides.
 *
 * Plan: plan:canvas-loop-memory, Track 1.
 */
import { readFileSync } from "node:fs";
import * as path from "node:path";

export interface BoxMemory {
  /** `memory.current` of the cgroup with the least headroom, in bytes. */
  current: number;
  /** That cgroup's `memory.high`, in bytes. */
  high: number;
  /** Sum of the `high` event counts over every guarded cgroup. */
  highEvents: number;
  /** Name of the cgroup with the least headroom (its last path segment). */
  limitName: string;
}

export interface BoxMemoryOptions {
  /** Where cgroup v2 is mounted (default `/sys/fs/cgroup`). */
  cgroupRoot?: string;
  /** The file naming this process's cgroup (default `/proc/self/cgroup`). */
  procCgroupFile?: string;
}

/** Bytes left below `memory.high`. */
export function headroom(memory: Pick<BoxMemory, "current" | "high">): number {
  return memory.high - memory.current;
}

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8").trim();
  } catch (_e) {
    return undefined;
  }
}

function readCount(file: string): number | undefined {
  const text = readText(file);
  if (text === undefined || !/^\d+$/u.test(text)) return undefined;
  return Number(text);
}

/**
 * The `high` count of one cgroup. `memory.events.local` counts the cgroup's
 * own events; `memory.events` also counts its descendants', so a sibling box
 * crossing its own limit would raise the shared slice's count. The file
 * without `.local` is the fallback where `.local` is absent (an old kernel).
 * An error text when neither file can be read.
 */
function highCount(dir: string): number | { unreadable: string } {
  for (const name of ["memory.events.local", "memory.events"]) {
    const text = readText(path.join(dir, name));
    if (text === undefined) continue;
    const line = text.split("\n").find((l) => l.startsWith("high "));
    const n = line === undefined ? 0 : Number(line.slice(5));
    return Number.isFinite(n) ? n : { unreadable: `${path.join(dir, name)} has no readable high count` };
  }
  return { unreadable: `${path.join(dir, "memory.events")} cannot be read` };
}

/** Path of the process's cgroup (`0::<path>`), or undefined without cgroup v2. */
function ownCgroup(procCgroupFile: string): string | undefined {
  const line = readText(procCgroupFile)?.split("\n").find((l) => l.startsWith("0::"));
  return line === undefined ? undefined : line.slice(3);
}

/** A cgroup with a numeric `memory.high` whose use or events could not be read: the guard cannot tell how close the box is. */
export interface BoxMemoryUnreadable {
  unreadable: string;
}

/**
 * The box's memory state. "unguarded" means no limit applies: no
 * `/proc/self/cgroup`, or every ancestor lacks `memory.high` (no controller)
 * or has `max`. A numeric `memory.high` whose `memory.current` or events
 * cannot be read is `{ unreadable }`, not unguarded.
 */
export function readBoxMemory(options?: BoxMemoryOptions): BoxMemory | BoxMemoryUnreadable | "unguarded" {
  const root = options?.cgroupRoot ?? "/sys/fs/cgroup";
  const own = ownCgroup(options?.procCgroupFile ?? "/proc/self/cgroup");
  if (own === undefined) return "unguarded";
  let tightest: BoxMemory | undefined;
  let events = 0;
  for (let rel = path.posix.normalize(`/${own}`); ; rel = path.posix.dirname(rel)) {
    const dir = path.join(root, rel);
    const highText = readText(path.join(dir, "memory.high"));
    if (highText !== undefined && highText !== "max") {
      if (!/^\d+$/u.test(highText)) return { unreadable: `${path.join(dir, "memory.high")} holds ${JSON.stringify(highText)}` };
      const current = readCount(path.join(dir, "memory.current"));
      if (current === undefined) return { unreadable: `${path.join(dir, "memory.current")} cannot be read` };
      const count = highCount(dir);
      if (typeof count !== "number") return count;
      events += count;
      const here: BoxMemory = { current, high: Number(highText), highEvents: 0, limitName: path.posix.basename(rel) };
      if (tightest === undefined || headroom(here) < headroom(tightest)) tightest = here;
    }
    if (rel === "/") break;
  }
  if (tightest === undefined) return "unguarded";
  return { ...tightest, highEvents: events };
}
