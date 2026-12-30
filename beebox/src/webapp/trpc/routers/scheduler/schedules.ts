import * as fs from "node:fs/promises";
import * as path from "node:path";
import {
  describeScheduleAction,
  parseScheduledScript,
  ScheduledScriptSchema,
} from "../../../../schemas/scheduled-script/schema.js";
import { isWithinBudget } from "../../../../schemas/scheduled-script/due.js";
import { cardFields, parseCardText } from "../../../../core/card-io.js";
import { createCardSchemaMap } from "../../../../schemas.js";
import { checkMissingConnectors } from "../../../../requirements.js";
import {
  loadScriptState,
  loadRunningScripts,
  type ScriptState,
} from "../../../../core/schedule/state.js";
import { describeCadence } from "../../../../core/schedule/describe.js";
import { loadRunHistory, type RunHistoryEntry, type RunPriority } from "../../../../core/schedule/summary.js";
import { getBoxDir } from "../../../../lib/paths/core.js";

/** Runs shown in a schedule row's strip; the panel shows the full history. */
const RUN_STRIP_LENGTH = 10;

export interface ScheduleEntry {
  name: string;
  description: string | undefined;
  /** Raw schedule expression, e.g. "cron 0 4 * * *" — for editing/debugging. */
  schedule: string;
  /** Human-readable cadence sentence, e.g. "At 4:00 AM, at most once every 20 hours". */
  cadence: string;
  scheduleType: "cron" | "at" | "rrule" | "wakeup-only";
  enabled: boolean;
  onWakeup: boolean;
  notBefore: string | undefined;
  until: string | undefined;
  runs: string;
  lastRun: string | null;
  lastResult: ScriptState["lastResult"];
  lastError: string | null;
  /** Why the last run deferred, when it said (`no-change`: it found nothing to do). */
  lastDeferReason: ScriptState["lastDeferReason"];
  runCount: number;
  /** The latest run's own summary, when it wrote one; the full history is `scheduler.runs`. */
  lastSummary: { priority: RunPriority; headline: string } | null;
  /** The last few runs, oldest first, for the row's run strip. */
  runStrip: Array<Pick<RunHistoryEntry, "ts" | "result" | "deferReason"> & { attention: boolean }>;
  once: boolean;
  budget?: { limitMs: number; windowMs: number; usedMs: number } | undefined;
  running?: { startedAt: string; triggeredBy: string } | undefined;
  missingRequirements?: string[] | undefined;
}

/** Entry returned when a schedule card fails to parse — surfaced rather than hidden. */
function parseErrorEntry(scriptName: string): ScheduleEntry {
  return {
    name: scriptName,
    description: undefined,
    schedule: "parse error",
    cadence: "parse error",
    scheduleType: "wakeup-only",
    enabled: false,
    onWakeup: false,
    notBefore: undefined,
    until: undefined,
    runs: "",
    lastRun: null,
    lastResult: null,
    lastError: null,
    lastDeferReason: null,
    runCount: 0,
    lastSummary: null,
    runStrip: [],
    once: false,
    budget: undefined,
    running: undefined,
  };
}

/** Human-readable schedule string plus its discriminating type. */
function describeSchedule(parsed: ReturnType<typeof parseScheduledScript>): {
  schedule: string;
  scheduleType: ScheduleEntry["scheduleType"];
} {
  const zone = parsed.timezone === undefined ? "" : ` ${parsed.timezone}`;
  if (parsed.cron) {
    return { schedule: `cron ${parsed.cron}${zone}`, scheduleType: "cron" };
  }
  if (parsed.at) {
    return { schedule: `at ${parsed.at}`, scheduleType: "at" };
  }
  if (parsed.rrule) {
    return { schedule: `rrule ${parsed.rrule.substring(0, 60)}${zone}`, scheduleType: "rrule" };
  }
  return { schedule: "on-wakeup only", scheduleType: "wakeup-only" };
}

interface BuildEntryOptions {
  boxRoot: string;
  scriptName: string;
  parsed: ReturnType<typeof parseScheduledScript>;
  running: Awaited<ReturnType<typeof loadRunningScripts>>;
  now: Date;
}

/** Assemble a fully-resolved schedule entry from a parsed card and its persisted state. */
async function buildScheduleEntry(options: BuildEntryOptions): Promise<ScheduleEntry> {
  const { boxRoot, scriptName, parsed, running, now } = options;
  const state = await loadScriptState(boxRoot, scriptName);
  const { schedule, scheduleType } = describeSchedule(parsed);

  let budgetInfo: { limitMs: number; windowMs: number; usedMs: number } | undefined;
  if (parsed.budget) {
    const check = isWithinBudget(parsed.budget, { recentRuns: state.recentRuns, now });
    budgetInfo = { limitMs: parsed.budget.limitMs, windowMs: parsed.budget.windowMs, usedMs: check.usedMs };
  }

  const lock = running.get(scriptName);
  const history = await loadRunHistory(boxRoot, scriptName);
  const latest = history.at(-1)?.summary;

  const missingReqs = parsed.requires
    ? await checkMissingConnectors(boxRoot, parsed.requires)
    : undefined;

  return {
    name: scriptName,
    description: parsed.description,
    schedule,
    cadence: describeCadence(parsed),
    scheduleType,
    enabled: parsed.enabled,
    onWakeup: parsed.onWakeup,
    notBefore: parsed.notBefore,
    until: parsed.until,
    runs: describeScheduleAction(parsed.action),
    lastRun: state.lastRun,
    lastResult: state.lastResult,
    lastError: state.lastError,
    lastDeferReason: state.lastDeferReason,
    runCount: state.runCount,
    lastSummary: latest === undefined ? null : { priority: latest.priority, headline: latest.headline },
    runStrip: history.slice(-RUN_STRIP_LENGTH).map((r) => ({
      ts: r.ts,
      result: r.result,
      ...(r.deferReason === undefined ? {} : { deferReason: r.deferReason }),
      attention: r.summary?.priority === "attention",
    })),
    once: parsed.once,
    budget: budgetInfo,
    running: lock ? { startedAt: lock.startedAt, triggeredBy: lock.triggeredBy } : undefined,
    missingRequirements: missingReqs && missingReqs.length > 0 ? missingReqs : undefined,
  };
}

/** List all schedule cards in a box, parsing each into a resolved entry. */
export async function listSchedules(boxRoot: string): Promise<ScheduleEntry[]> {
  const schedulesDir = getBoxDir(boxRoot, "schedules");

  let files: string[];
  try {
    files = (await fs.readdir(schedulesDir)).filter((f) =>
      f.endsWith(".scheduled-script.card")
    );
  } catch (_e) {
    // No schedules directory means there are no schedules to list.
    return [];
  }

  const schedules: ScheduleEntry[] = [];
  const now = new Date();
  const running = await loadRunningScripts(boxRoot);

  for (const file of files) {
    const scriptName = file.replace(".scheduled-script.card", "");
    const cardPath = path.join(schedulesDir, file);

    let parsed;
    try {
      const content = await fs.readFile(cardPath, "utf-8");
      const card = parseCardText(content, { source: file, schemas: await createCardSchemaMap(boxRoot) });
      parsed = parseScheduledScript(cardFields(card, ScheduledScriptSchema));
    } catch (e) {
      console.warn(`Failed to parse schedule "${scriptName}", listing as parse error:`, e);
      schedules.push(parseErrorEntry(scriptName));
      continue;
    }

    schedules.push(await buildScheduleEntry({ boxRoot, scriptName, parsed, running, now }));
  }

  return schedules;
}
