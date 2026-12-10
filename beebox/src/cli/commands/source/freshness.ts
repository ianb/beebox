/**
 * "Cannot tell": a source whose last successful read is older than a watch
 * allows. The watch exits 3 with an `Inconclusive:` line, which the scheduler
 * records as neither a success nor a failure, in place of staying silent or
 * acting on old data as if it were fresh. Each target of a by-target source
 * is checked too. See plan:web-data-sources (Track C, `--max-age`).
 */

import type { StoreMeta } from "../../../core/sources/state.js";
import { parseDuration } from "../../../scheduled-script-duration.js";
import { formatSourceInconclusiveLine } from "../../../shared/inconclusive.js";
import { formatDuration } from "../../../shared/relative-time.js";

/** Milliseconds for a duration option, or null when it does not parse. */
export function durationMs(text: string): number | null {
  try {
    return parseDuration(text);
  } catch (_e) {
    return null;
  }
}

function tooOld(lastOk: string | undefined, { now, maxAgeMs }: { now: string; maxAgeMs: number }): string | null {
  if (lastOk === undefined) return "never read";
  const age = Date.parse(now) - Date.parse(lastOk);
  return age > maxAgeMs ? `last read ${formatDuration(age)} ago` : null;
}

/** The inconclusive line when the source, or any of its targets, is older than `maxAgeMs`; else null. */
export function staleLine(source: string, { meta, now, maxAgeMs }: { meta: StoreMeta; now: string; maxAgeMs: number }): string | null {
  const limit = { now, maxAgeMs };
  const whole = tooOld(meta.lastOk, limit);
  const parts = whole === null ? [] : [whole];
  for (const [target, state] of Object.entries(meta.targets)) {
    // A target the recipe no longer reads is history, not a stale part of the source.
    if (state.unreportedSince !== undefined) continue;
    const part = tooOld(state.lastOk, limit);
    if (part !== null && whole === null) parts.push(`${target} ${part}`);
  }
  if (parts.length === 0) return null;
  return formatSourceInconclusiveLine({ source, detail: `${parts.join(", ")}; the limit is ${formatDuration(maxAgeMs)}` });
}
