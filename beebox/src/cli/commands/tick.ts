/**
 * bbx tick - Evaluate and run due scheduled scripts.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Command } from "commander";
import { requireBoxRoot, getBoxDir } from "../../lib/paths/core.js";
import { getBoxTime } from "../../lib/time.js";
import {
  describeScheduleAction,
  parseScheduledScript,
  ScheduledScriptSchema,
} from "../../schemas/scheduled-script/schema.js";
import { cardFields, parseCardText } from "../../core/card-io.js";
import { createCardSchemaMap } from "../../schemas.js";
import { loadScriptState, loadRunningScripts } from "../../core/schedule/state.js";
import {
  readScheduleFiles,
  busyReasonNow, tickBusyState,
  evaluateSkip,
  executeScript,
} from "../tick-helpers.js";
import { errorMessage } from "../../shared/error-guards.js";
import { checkRequiredConnectors, noteTickSkip, promoteDeferredRun } from "../../core/schedule/promotion.js";

export interface TickOptions {
  dryRun?: boolean;
  script?: string;
  /** When true, capture subprocess output instead of inheriting stdio */
  quiet?: boolean;
  /** Run the script named by `script` even if it isn't due, its budget is
   * spent, or a chat session is active (a forced run often originates from
   * chat). Liveness gates still apply: a live lock-group holder and running
   * scripts/procedures defer even under force. */
  force?: boolean;
  /** Print the tick's result as one JSON object on stdout (see `TickReport`).
   * Implies `quiet`: stdout carries nothing else. */
  json?: boolean;
}

export interface ScriptResult {
  name: string;
  /** "inconclusive": the script's work completed but its check reached no
   *  verdict. Separate from "error" so a non-answer is never counted as one.
   *  "skipped" is also a run that deferred with a marker (`error` says why). */
  status: "ran" | "skipped" | "error" | "inconclusive";
  command?: string;
  durationMs?: number;
  /** On "error" or "inconclusive": what went wrong. */
  error?: string;
  /** On "skipped": why the script did not run (not due, disabled, budget
   *  exceeded, system busy, a defer marker from the run itself). */
  reason?: string;
}

/** What `bbx tick --json` prints: the tick's result plus whether it was a dry
 *  run, where "ran" means the script would run. */
export interface TickReport extends TickResult {
  dryRun: boolean;
}

export interface TickResult {
  ranCount: number;
  skipCount: number;
  errorCount: number;
  /** Runs whose work completed but whose check reached no verdict. */
  inconclusiveCount: number;
  scripts: ScriptResult[];
}

export async function runTick(boxRoot: string, options: TickOptions): Promise<TickResult> {
  const schedulesDir = getBoxDir(boxRoot, "schedules");
  const now = getBoxTime(boxRoot);

  const readFiles = await readScheduleFiles(schedulesDir, options);
  if (readFiles === null) {
    return { ranCount: 0, skipCount: 0, errorCount: 0, inconclusiveCount: 0, scripts: [] };
  }
  let files = readFiles;

  if (options.script) {
    files = files.filter(
      (f) => f.replace(".scheduled-script.card", "") === options.script
    );
    if (files.length === 0) {
      console.error(`Script not found: ${options.script}`);
      process.exit(1);
    }
  }

  let ranCount = 0;
  let skipCount = 0;
  let errorCount = 0;
  let inconclusiveCount = 0;
  const scripts: ScriptResult[] = [];

  // Load currently running scripts for lock-group conflict detection
  const running = await loadRunningScripts(boxRoot);

  // A running script or procedure defers the whole tick. A replying chat defers
  // most cards, which `busyReasonNow` decides just before each one starts.
  const { state: busy, blockers } = await tickBusyState(boxRoot, { running, options });
  const busyReason = `system busy: ${blockers.join(", ")}`;
  if (busy === "defer-all") {
    const deferred = files.map((f): ScriptResult => ({ name: f.replace(".scheduled-script.card", ""), status: "skipped", reason: busyReason }));
    return { ranCount: 0, skipCount: files.length, errorCount: 0, inconclusiveCount: 0, scripts: deferred };
  }

  for (const file of files) {
    const scriptName = file.replace(".scheduled-script.card", "");
    const cardPath = path.join(schedulesDir, file);

    let parsed;
    try {
      const content = await fs.readFile(cardPath, "utf-8");
      const card = parseCardText(content, { source: file, schemas: await createCardSchemaMap(boxRoot) });
      parsed = parseScheduledScript(cardFields(card, ScheduledScriptSchema));
    } catch (err) {
      if (!options.quiet) console.error(`  Error parsing ${file}: ${errorMessage(err)}`);
      errorCount++;
      scripts.push({ name: scriptName, status: "error", error: `parse: ${errorMessage(err)}` });
      continue;
    }

    const state = await loadScriptState(boxRoot, scriptName);
    const skip = await evaluateSkip({ boxRoot, parsed, scriptName, state, now, running, options });
    // The promotion rule (a requested schedule that cannot run says so once).
    const promotion = { boxRoot, scriptName, parsed, state, now };
    if (skip !== null) {
      if (skip.line) console.log(skip.line);
      if (skip.cause !== undefined && !options.dryRun) await noteTickSkip(promotion, skip.cause);
      skipCount++;
      scripts.push({ name: scriptName, status: "skipped", reason: skip.reason });
      continue;
    }

    if (!options.dryRun) await checkRequiredConnectors(promotion);
    const busyNow = await busyReasonNow(boxRoot, { parsed, options });
    if (busyNow !== null) {
      skipCount++;
      scripts.push({ name: scriptName, status: "skipped", reason: busyNow });
      continue;
    }

    if (options.dryRun) {
      const command = describeScheduleAction(parsed.action);
      if (!options.quiet) console.log(`Would run: ${scriptName} → ${command}`);
      ranCount++;
      scripts.push({ name: scriptName, status: "ran", command });
      continue;
    }

    const result = await executeScript({ boxRoot, parsed, scriptName, cardPath, file, state, now, options });
    await promoteDeferredRun(promotion);
    scripts.push(result);
    if (result.status === "ran") ranCount++;
    else if (result.status === "inconclusive") inconclusiveCount++;
    else if (result.status === "skipped") skipCount++;
    else errorCount++;
  }

  if (!options.quiet) {
    if (options.dryRun) {
      console.log(`\n${ranCount} script(s) would run, ${skipCount} not due.`);
    } else {
      const unjudged = inconclusiveCount > 0 ? `, ${inconclusiveCount} inconclusive` : "";
      console.log(
        `\nTick complete: ${ranCount} ran, ${skipCount} skipped, ${errorCount} errors${unjudged}.`
      );
    }
  }

  return { ranCount, skipCount, errorCount, inconclusiveCount, scripts };
}

export const tickCommand = new Command("tick")
  .description("Evaluate and run due scheduled scripts")
  .option("--dry-run", "Show what would run without executing")
  .option("--script <name>", "Only evaluate a specific script (by filename stem)")
  .option("--force", "Run the --script now, bypassing schedule, budget, and active-chat checks")
  .option("--json", "Print one JSON object with a ran, skipped (with reason), or error record per script; the exit status stays 0")
  .option("--box <path>", "Box root path (defaults to current directory)")
  .action(async (options: TickOptions & { box?: string }) => {
    if (options.force && !options.script) {
      console.error("--force requires --script <name>");
      process.exit(1);
    }
    const boxRoot = options.box ?? await requireBoxRoot();
    const result = await runTick(boxRoot, options.json ? { ...options, quiet: true } : options);
    if (options.json) {
      const report: TickReport = { dryRun: options.dryRun === true, ...result };
      console.log(JSON.stringify(report, null, 2));
    }
  });
