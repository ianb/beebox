/**
 * The box's memory state, read from its cgroup (v2), for `bbx figure run`.
 *
 * A box above `memory.high` is throttled, not killed, so a large headless
 * render can stall every process in the box. The run reads this before it
 * starts and while it runs. Every ancestor cgroup with a numeric `memory.high`
 * counts (the box's own unit and the shared `beebox-boxes.slice`); the one with
 * the least headroom decides.
 *
 * Use is `memory.current` less what the kernel frees on demand (`inactive_file`
 * and `slab_reclaimable` in `memory.stat`): on production most of a box's
 * `memory.current` is file and dentry cache (2026-11-29: 0.48 of 1.39 GB was
 * anonymous memory), and counting it refused renders on a box with room.
 * Throttling itself shows as memory stall (`memory.pressure`), not as a count of
 * `high` events, which rise whenever the kernel trims cache at the limit.
 *
 * Plan: plan:canvas-loop-memory, Track 1.
 */
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { isRecord } from "../../../shared/is-record.js";

export interface BoxMemory {
  /** Memory in use in the cgroup with the least headroom, less reclaimable cache, in bytes. */
  used: number;
  /** That cgroup's `memory.high`, in bytes. */
  high: number;
  /** The box's own cgroup: percent of the last 10 s every task in it waited on memory (`memory.pressure` full avg10); 0 without PSI. */
  stall: number;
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
export function headroom(memory: Pick<BoxMemory, "used" | "high">): number {
  return memory.high - memory.used;
}

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8").trim();
  } catch (_e) {
    return undefined;
  }
}

/** A file's text; "missing" only when it does not exist, `{ error }` for any other read failure. */
function readTextOrMissing(file: string): string | "missing" | { error: string } {
  try {
    return readFileSync(file, "utf8").trim();
  } catch (e) {
    const code = isRecord(e) ? e["code"] : undefined;
    if (code === "ENOENT" || code === "ENOTDIR") return "missing";
    return { error: `${file} cannot be read (${typeof code === "string" ? code : "error"})` };
  }
}

function readCount(file: string): number | undefined {
  const text = readText(file);
  if (text === undefined || !/^\d+$/u.test(text)) return undefined;
  return Number(text);
}

/** Bytes the kernel frees on demand (`inactive_file` + `slab_reclaimable`); 0 when `memory.stat` lacks them (counted as in use). */
function reclaimable(dir: string): number | { unreadable: string } {
  const read = readTextOrMissing(path.join(dir, "memory.stat"));
  if (typeof read === "object") return { unreadable: read.error };
  if (read === "missing") return 0;
  let bytes = 0;
  for (const line of read.split("\n")) {
    const [key, value] = line.split(" ");
    if ((key === "inactive_file" || key === "slab_reclaimable") && value !== undefined && /^\d+$/u.test(value)) bytes += Number(value);
  }
  return bytes;
}

/** `full avg10` of a cgroup's `memory.pressure`, in percent; 0 where PSI is off (no file). */
function stallOf(dir: string): number | { unreadable: string } {
  const read = readTextOrMissing(path.join(dir, "memory.pressure"));
  if (typeof read === "object") return { unreadable: read.error };
  if (read === "missing") return 0;
  const m = /^full avg10=(\d+(?:\.\d+)?)/mu.exec(read);
  return m?.[1] === undefined ? { unreadable: `${path.join(dir, "memory.pressure")} has no full avg10` } : Number(m[1]);
}

/** Path of the process's cgroup (`0::<path>`), or undefined without cgroup v2. */
function ownCgroup(procCgroupFile: string): string | undefined {
  const line = readText(procCgroupFile)?.split("\n").find((l) => l.startsWith("0::"));
  return line === undefined ? undefined : line.slice(3);
}

/** A cgroup with a numeric `memory.high` whose use could not be read: the guard cannot tell how close the box is. */
export interface BoxMemoryUnreadable {
  unreadable: string;
}

/**
 * The box's memory state. "unguarded" means no limit applies: no
 * `/proc/self/cgroup`, or every ancestor lacks `memory.high` (no controller)
 * or has `max`. A `memory.high` that exists but cannot be read, or a numeric `memory.high` whose `memory.current`,
 * `memory.stat` or `memory.pressure` exists but cannot be read is `{ unreadable }`, not unguarded.
 */
export function readBoxMemory(options?: BoxMemoryOptions): BoxMemory | BoxMemoryUnreadable | "unguarded" {
  const root = options?.cgroupRoot ?? "/sys/fs/cgroup";
  const own = ownCgroup(options?.procCgroupFile ?? "/proc/self/cgroup");
  if (own === undefined) return "unguarded";
  const ownRel = path.posix.normalize(`/${own}`);
  let tightest: BoxMemory | undefined;
  let stall = 0;
  for (let rel = ownRel; ; rel = path.posix.dirname(rel)) {
    const dir = path.join(root, rel);
    const highRead = readTextOrMissing(path.join(dir, "memory.high"));
    if (typeof highRead === "object") return { unreadable: highRead.error };
    const highText = highRead === "missing" ? undefined : highRead;
    if (highText !== undefined && highText !== "max") {
      if (!/^\d+$/u.test(highText)) return { unreadable: `${path.join(dir, "memory.high")} holds ${JSON.stringify(highText)}` };
      const current = readCount(path.join(dir, "memory.current"));
      if (current === undefined) return { unreadable: `${path.join(dir, "memory.current")} cannot be read` };
      const free = reclaimable(dir);
      if (typeof free !== "number") return free;
      if (rel === ownRel) {
        const s = stallOf(dir);
        if (typeof s !== "number") return s;
        stall = s;
      }
      const here: BoxMemory = { used: Math.max(0, current - free), high: Number(highText), stall: 0, limitName: path.posix.basename(rel) };
      if (tightest === undefined || headroom(here) < headroom(tightest)) tightest = here;
    }
    if (rel === "/") break;
  }
  if (tightest === undefined) return "unguarded";
  return { ...tightest, stall };
}
