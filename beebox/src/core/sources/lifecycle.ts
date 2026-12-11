/**
 * A source's life on disk: creating its two cards, and changing its status.
 * A source is scheduled by a `scheduled-script` card named `source-<name>`
 * whose command is `bbx source run <Name>`, so there is one scheduler and one
 * budget rule. See plan:web-data-sources (Track B).
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { cardFields, loadCardFile, readCardFrontmatter, serializeCardText } from "../card-io.js";
import { BOX_DIRS } from "../../lib/paths/core.js";
import { errnoCode } from "../../shared/error-guards.js";
import { createCardSchemaMap } from "../../schemas.js";
import { createScheduledScriptTemplate, ScheduledScriptSchema } from "../../schemas/scheduled-script/schema.js";
import { SourceSchema, type SourceFields, type SourceStatus } from "../../schemas/source/schema.js";
import { parseDuration } from "../../scheduled-script-duration.js";
import { sourcePaths } from "./paths.js";

const NAME = /^[\dA-Za-z][\w-]*$/;

export function isSourceName(name: string): boolean {
  return NAME.test(name);
}

/** The box-relative path of the schedule card that runs a source. */
export function sourceScheduleRel(name: string): string {
  return `${BOX_DIRS.schedules}/source-${name}.scheduled-script.card`;
}

export function sourceRunCommand(name: string): string {
  return `bbx source run ${name}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A cron expression for "every <duration>". The minute (and for a daily
 * cadence the hour) comes from the name, so twenty sources do not all run at
 * the top of the hour. Returns null for a duration cron cannot express.
 */
export function everyToCron(every: string, name: string): string | null {
  let ms: number;
  try {
    ms = parseDuration(every);
  } catch (_e) {
    return null;
  }
  const spread = createHash("sha256").update(name).digest().readUInt16BE(0);
  const minute = spread % 60;
  if (ms === DAY) return `${minute} ${spread % 24} * * *`;
  if (ms >= HOUR && ms < DAY && ms % HOUR === 0 && DAY % ms === 0) return ms === HOUR ? `${minute} * * * *` : `${minute} */${ms / HOUR} * * *`;
  if (ms >= MINUTE && ms < HOUR && ms % MINUTE === 0 && HOUR % ms === 0) return `*/${ms / MINUTE} * * * *`;
  return null;
}

export interface NewSource {
  name: string;
  fields: SourceFields;
  /** Absent for an on-demand source. */
  schedule?: { cron: string; until?: string; lockGroup?: string };
}

/** Write the source card and, unless on demand, its schedule card. Returns the box-relative paths written. */
export async function writeNewSource(boxRoot: string, { name, fields, schedule }: NewSource): Promise<string[]> {
  const paths = sourcePaths(boxRoot, name);
  await fs.mkdir(path.dirname(paths.card), { recursive: true });
  await fs.writeFile(paths.card, serializeCardText({ schema: SourceSchema, fields }), { flag: "wx" });
  if (schedule === undefined) return [paths.cardRel];
  const scheduleRel = sourceScheduleRel(name);
  const content = createScheduledScriptTemplate({
    cron: schedule.cron,
    runs: sourceRunCommand(name),
    description: `Runs the source ${name}`,
    reasonRef: `/${paths.cardRel}`,
    ...(schedule.until === undefined ? {} : { until: schedule.until }),
    ...(schedule.lockGroup === undefined ? {} : { lockGroup: schedule.lockGroup }),
  });
  await fs.mkdir(path.join(boxRoot, BOX_DIRS.schedules), { recursive: true });
  await fs.writeFile(path.join(boxRoot, scheduleRel), content, { flag: "wx" });
  return [paths.cardRel, scheduleRel];
}

/** Schedule cards whose command reads this source: its own run, and the watches over it. */
async function schedulesFor(boxRoot: string, name: string): Promise<string[]> {
  const dir = path.join(boxRoot, BOX_DIRS.schedules);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
  const out: string[] = [];
  for (const file of files.filter((f) => f.endsWith(".scheduled-script.card")).toSorted()) {
    const runs = readCardFrontmatter(await fs.readFile(path.join(dir, file), "utf8"))?.["runs"];
    if (typeof runs !== "string") continue;
    const reads = [...runs.matchAll(/(?:^|[\s&(;|])bbx source (?:run|watch|due) ["']?([\w-]+)["']?(?=\s|$)/g)].some((match) => match[1] === name);
    if (reads) out.push(`${BOX_DIRS.schedules}/${file}`);
  }
  return out;
}

export interface StatusChange {
  name: string;
  status: SourceStatus;
  reason?: string;
  /**
   * Also disable the watches over the source (`bbx source watch`, `bbx
   * source due` schedules whose command names it directly). True when a
   * person stops a source. False when a source ends by itself (`finished`,
   * `gone`): its watch must still run to deliver the last change.
   */
  watches: boolean;
  /** Set when a building source is started: its watches pass nothing older. */
  activeSince?: string;
}

/**
 * Set a source's status. A source that is no longer active stops being
 * scheduled: its own schedule is disabled. Setting it active again enables
 * its own schedule, and with `watches` the watches over it. Returns
 * the box-relative paths changed, for one commit.
 */
export async function setSourceStatus(boxRoot: string, { name, status, reason, watches, activeSince }: StatusChange): Promise<string[]> {
  const paths = sourcePaths(boxRoot, name);
  const cardSchemas = await createCardSchemaMap(boxRoot);
  const card = await loadCardFile(paths.card, { cardSchemas });
  const { "operating-reason": _old, ...rest } = cardFields(card, SourceSchema);
  const fields: SourceFields = { ...rest, operating: status, ...(reason === undefined ? {} : { "operating-reason": reason }), ...(activeSince === undefined ? {} : { "active-since": activeSince }) };
  await fs.writeFile(paths.card, serializeCardText({ schema: SourceSchema, fields }));
  const changed = [paths.cardRel];
  const own = sourceScheduleRel(name);
  const targets = watches ? await schedulesFor(boxRoot, name) : [own];
  for (const rel of targets) {
    let schedule;
    try {
      schedule = await loadCardFile(path.join(boxRoot, rel), { cardSchemas });
    } catch (e) {
      // An on-demand source has no schedule card.
      if (errnoCode(e) === "ENOENT") continue;
      throw e;
    }
    const scheduleFields = { ...cardFields(schedule, ScheduledScriptSchema), enabled: status === "active" };
    await fs.writeFile(path.join(boxRoot, rel), serializeCardText({ schema: ScheduledScriptSchema, fields: scheduleFields }));
    changed.push(rel);
  }
  return changed;
}
