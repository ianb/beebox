/**
 * bbx scheduler - Manage the schedule runner daemon.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { execSync } from "node:child_process";
import { Command } from "commander";
import {
  loadSchedulerConfig,
  boxEntryProblem,
  isBox,
  runScheduler,
  runSchedulerPass,
  type LogEntry,
} from "../../../core/schedule/scheduler/core.js";
import { BBX_STATE_DIR } from "../../../lib/state-dir.js";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { lastExitProblem, plistProblem, schedulerPlist } from "./launchd.js";
import {
  loadBoxesConfig,
  addBoxToManifest,
  removeBoxFromManifest,
} from "../../../core/box/boxes-config.js";
import {
  resolveLogBoxes,
  readBoxEntries,
  renderLogEntry,
  type LogFilters,
} from "./helpers.js";

const PLIST_LABEL = "com.beebox.scheduler";
const PLIST_PATH = path.join(
  os.homedir(),
  "Library/LaunchAgents",
  `${PLIST_LABEL}.plist`
);
const STDERR_LOG = path.join(BBX_STATE_DIR, "scheduler-stderr.log");

/** The installed `bbx`: the one on PATH, else this package's own launcher. */
function installedBbxPath(): string {
  try {
    return execSync("which bbx", { encoding: "utf-8" }).trim();
  } catch (_e) {
    // `which` exits non-zero, with no detail, when PATH holds no bbx.
    const own = path.join(PACKAGE_ROOT, "bin", "bbx");
    console.warn(`Warning: no bbx on PATH; using ${own}`);
    return own;
  }
}

/** The installed plist's text, or null when none is installed. */
async function readInstalledPlist(): Promise<string | null> {
  try {
    return await fs.readFile(PLIST_PATH, "utf-8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
    return null;
  }
}

export const schedulerCommand = new Command("scheduler")
  .description("Manage the schedule runner daemon");

schedulerCommand
  .command("start")
  .description("Run the scheduler daemon (foreground)")
  .option("--interval <seconds>", "Poll interval in seconds", "60")
  .action(async (options: { interval: string }) => {
    await runScheduler({ intervalSeconds: parseInt(options.interval, 10) });
  });

// One box, one pass, as whoever runs it: on a unit host, systemd runs this as
// the box's user inside the box sandbox (deploy/systemd/beebox-pass@.service),
// started by the daemon through bbx-box-run. Exit 0 whether the pass ran or
// was deferred by maintenance; 1 when the path is not a box.
schedulerCommand
  .command("pass")
  .description("Run one scheduler pass over one box (what the daemon does per box)")
  .argument("<boxRoot>", "The box root")
  .action(async (boxRoot: string) => {
    const outcome = await runSchedulerPass(path.resolve(boxRoot));
    if (outcome === "not-a-box") process.exit(1);
    if (outcome === "maintenance") console.log("Box is closed for maintenance; the pass was deferred.");
  });

// `bbx scheduler {add,remove,list}` are deprecated aliases — the box
// manifest they manage now feeds only the scheduler, and its canonical
// commands live under `bbx boxes`. Keep these working for scripts that already
// use them.

function deprecationNotice(newCommand: string): void {
  console.error(
    `[deprecated] Use \`bbx boxes ${newCommand}\` instead — ` +
      "`bbx scheduler` box management will be removed in a future release.",
  );
}

schedulerCommand
  .command("add")
  .description("[deprecated] Use `bbx boxes add` instead")
  .argument("<path>", "Path to the box")
  .action(async (boxPath: string) => {
    deprecationNotice("add");
    const resolved = path.resolve(boxPath);
    if (!(await isBox(resolved))) {
      console.error(`Not a valid box (needs a package.json declaring beebox and _config/): ${resolved}`);
      process.exit(1);
    }
    const added = await addBoxToManifest(resolved);
    console.log(added ? `Added: ${resolved}` : `Already configured: ${resolved}`);
  });

schedulerCommand
  .command("remove")
  .description("[deprecated] Use `bbx boxes remove` instead")
  .argument("<path>", "Path to the box")
  .action(async (boxPath: string) => {
    deprecationNotice("remove");
    const resolved = path.resolve(boxPath);
    const removed = await removeBoxFromManifest(resolved);
    if (!removed) {
      console.error(`Not configured: ${resolved}`);
      process.exit(1);
    }
    console.log(`Removed: ${resolved}`);
  });

schedulerCommand
  .command("list")
  .description("[deprecated] Use `bbx boxes list` instead")
  .action(async () => {
    deprecationNotice("list");
    const config = await loadBoxesConfig();
    if (config.boxes.length === 0) {
      console.log("No boxes configured. Use `bbx boxes add <path>` to add one.");
      return;
    }
    for (const box of config.boxes) {
      const problem = await boxEntryProblem(box);
      console.log(problem === null ? `  ${box}` : `! ${box} (${problem})`);
    }
  });

schedulerCommand
  .command("status")
  .description("Show scheduler status")
  .action(async () => {
    const config = await loadSchedulerConfig();
    console.log(`Configured boxes: ${config.boxes.length}`);
    for (const box of config.boxes) {
      const problem = await boxEntryProblem(box);
      console.log(problem === null ? `  ✓ ${box}` : `  ✗ ${box} (${problem})`);
    }

    // Check launchd status
    try {
      const output = execSync(`launchctl list ${PLIST_LABEL} 2>&1`, {
        encoding: "utf-8",
      });
      console.log("\nLaunchd service: loaded");
      // Extract PID if running
      const pidMatch = output.match(/"PID"\s*=\s*(\d+)/);
      if (pidMatch) {
        console.log(`  PID: ${pidMatch[1]}`);
      }
      const exitProblem = lastExitProblem(output);
      if (exitProblem !== null) console.log(`  ✗ ${exitProblem}. See ${STDERR_LOG}`);
    } catch (_e) {
      // launchctl exits non-zero when the label isn't loaded — the
      // error carries no detail beyond "not loaded", which we report.
      console.log("\nLaunchd service: not loaded");
    }

    const plist = await readInstalledPlist();
    console.log(`\nPlist: ${PLIST_PATH}${plist === null ? " (not installed)" : ""}`);
    const stale = plist === null ? null : plistProblem(plist, installedBbxPath());
    if (stale !== null) console.log(`  ✗ ${stale}`);
    console.log("Logs: <boxRoot>/.beebox/scheduler.jsonl");
  });

schedulerCommand
  .command("install")
  .description("Install launchd plist for auto-start")
  .option("--auto-load", "Run `launchctl load` after writing the plist")
  .action(async (options: { autoLoad?: boolean }) => {
    const bbxPath = installedBbxPath();

    // launchd doesn't source shell profiles, so PATH won't include nvm/node.
    // Capture the current PATH so the daemon can find node.
    const currentPath = process.env.PATH ?? "/usr/bin:/bin:/usr/sbin:/sbin";

    const plist = schedulerPlist({ label: PLIST_LABEL, bbxPath, pathEnv: currentPath, log: STDERR_LOG });

    await fs.mkdir(BBX_STATE_DIR, { recursive: true });
    await fs.mkdir(path.dirname(PLIST_PATH), { recursive: true });
    await fs.writeFile(PLIST_PATH, plist);
    console.log(`Wrote ${PLIST_PATH}`);
    console.log();

    if (options.autoLoad) {
      try {
        execSync(`launchctl load ${PLIST_PATH} 2>&1`);
        console.log("Loaded launchd service — the scheduler is now running.");
        console.log();
        console.log("To stop it:");
        console.log(`  launchctl unload ${PLIST_PATH}`);
        return;
      } catch (e) {
        // Auto-load failed (e.g. already loaded, or launchctl unavailable).
        // Fall through to print the manual instructions below.
        console.warn(`Auto-load failed: ${errorMessage(e)}`);
        console.warn("Falling back to manual instructions.");
        console.log();
      }
    }

    console.log("To start the scheduler:");
    console.log(`  launchctl load ${PLIST_PATH}`);
    console.log("  (or re-run with --auto-load to do this automatically)");
    console.log();
    console.log("To stop it:");
    console.log(`  launchctl unload ${PLIST_PATH}`);
  });

schedulerCommand
  .command("log")
  .description("Show scheduler log entries")
  .option("--box <path>", "Show logs for a specific box (default: all configured boxes)")
  .option("--limit <n>", "Max entries to show", "20")
  .option("--errors", "Only show entries with errors")
  .option("--script <name>", "Only show entries where this script ran or errored")
  .option("--json", "Output raw JSONL")
  .action(async (options: { box?: string; limit: string; errors?: boolean; script?: string; json?: boolean }) => {
    const limit = parseInt(options.limit, 10);

    const boxes = await resolveLogBoxes(options.box);
    if (boxes.length === 0) {
      console.log("No boxes configured.");
      return;
    }

    // Read entries from all box logs
    const filters: LogFilters = { errors: options.errors, script: options.script };
    const allEntries: LogEntry[] = [];
    for (const boxPath of boxes) {
      allEntries.push(...(await readBoxEntries(boxPath, filters)));
    }

    // Sort newest first
    allEntries.sort((a, b) => b.ts.localeCompare(a.ts));
    const shown = allEntries.slice(0, limit);

    if (options.json) {
      for (const e of shown) {
        console.log(JSON.stringify(e));
      }
      return;
    }

    if (shown.length === 0) {
      console.log("No matching log entries.");
      return;
    }

    for (const e of shown) {
      renderLogEntry(e, options.script);
    }

    if (allEntries.length > limit) {
      console.log(`\n(${allEntries.length - limit} more entries, use --limit to see more)`);
    }
  });

schedulerCommand
  .command("uninstall")
  .description("Remove launchd plist")
  .action(async () => {
    try {
      execSync(`launchctl unload ${PLIST_PATH} 2>&1`);
      console.log("Unloaded launchd service");
    } catch (_e) {
      // unload fails when the service isn't loaded — fine during
      // uninstall, the goal (not loaded) is already met.
      console.log("Launchd service was not loaded");
    }

    try {
      await fs.unlink(PLIST_PATH);
      console.log(`Removed ${PLIST_PATH}`);
    } catch (_e) {
      // unlink fails when the plist is already absent — the desired
      // end state (no plist) is already satisfied.
      console.log(`Plist not found: ${PLIST_PATH}`);
    }
  });
