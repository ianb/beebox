/**
 * The schedules that read a source's changes or dates, and how far each got.
 * A schedule's card names the source in its command; its progress is in the
 * scheduler's state. A watch inside a trick, a view, or a reader that keeps
 * its own position is not known here. See plan:source-runs-and-readers
 * (Track B).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { BOX_DIRS } from "../../lib/paths/core.js";
import { errnoCode } from "../../shared/error-guards.js";
import { readCardFrontmatter } from "../card-io.js";
import { loadScriptState } from "../schedule/state.js";
import { parsePosition, resolvePosition, type LogExtent } from "./position.js";
import { parseCarry, sourceCommands, type SourceCommand } from "./progress.js";
import type { Change } from "./state.js";

const SCHEDULE_SUFFIX = ".scheduled-script.card";

export interface SourceSchedule {
  /** Box-relative path of the schedule card. */
  rel: string;
  name: string;
  enabled: boolean;
  /** Every source command in its `runs:`. */
  commands: SourceCommand[];
}

/** The schedules whose command names this source. */
export async function schedulesOf(boxRoot: string, source: string): Promise<SourceSchedule[]> {
  const dir = path.join(boxRoot, BOX_DIRS.schedules);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
  const out: SourceSchedule[] = [];
  for (const file of files.filter((f) => f.endsWith(SCHEDULE_SUFFIX)).toSorted()) {
    const fields = readCardFrontmatter(await fs.readFile(path.join(dir, file), "utf8"));
    const runs = fields?.["runs"];
    if (typeof runs !== "string") continue;
    const commands = sourceCommands(runs);
    if (!commands.some((command) => command.source === source)) continue;
    out.push({ rel: `${BOX_DIRS.schedules}/${file}`, name: file.slice(0, -SCHEDULE_SUFFIX.length), enabled: fields?.["enabled"] !== false, commands });
  }
  return out;
}

export interface SourceReader {
  /** The schedule card's name. */
  schedule: string;
  kind: "watch" | "due";
  enabled: boolean;
  lastRun?: string;
  /** Changes after a watch's position, before its own filters. Absent before its first run. */
  waiting?: number;
  /** Changes deleted by retention before the watch read them. */
  lost?: { from: number; to: number };
  /** More changes waited than the watch may pass; it stays held until its command changes. */
  held?: true;
}

export async function readersOf(boxRoot: string, { source, log, changes }: { source: string; log: LogExtent; changes: readonly Change[] }): Promise<SourceReader[]> {
  const out: SourceReader[] = [];
  for (const schedule of await schedulesOf(boxRoot, source)) {
    const { lastRun, carry } = await loadScriptState(boxRoot, schedule.name);
    const parsed = parseCarry(carry ?? "");
    const readers = schedule.commands.filter((command) => command.verb !== "run");
    for (const { verb, source: named } of readers) {
      if (named !== source || verb === "run") continue;
      const reader: SourceReader = { schedule: schedule.name, kind: verb, enabled: schedule.enabled, ...(lastRun === null ? {} : { lastRun }) };
      if (verb === "watch") {
        const unnamed = parsed.kind === "unnamed" && readers.length === 1 ? { at: parsed.text } : undefined;
        const entry = parsed.kind === "progress" ? parsed.progress.watch?.[source] : unnamed;
        const position = entry === undefined ? null : parsePosition(entry.at);
        if (position !== null) {
          const { after, gap } = resolvePosition(position, log);
          if (gap?.kind === "pruned") reader.lost = { from: gap.from, to: gap.to };
          reader.waiting = changes.filter((change) => change.seq > after).length;
        }
        if (entry !== undefined && "held" in entry && entry.held !== undefined) reader.held = true;
      }
      out.push(reader);
    }
  }
  return out;
}
