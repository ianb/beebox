/**
 * bbx source: run and read the box's web data sources. A source is a card in
 * `_config/sources/`; its records live in the store beside it. See
 * plan:web-data-sources (Track C).
 */

import { Command } from "commander";
import { launchRecipe } from "../../../core/sources/launch.js";
import { requireBoxRoot } from "../../../lib/paths/core.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { runSourceChanges, type SourceChangesOptions } from "./changes.js";
import { runSourceRun, type SourceRunOptions } from "./run.js";
import { runSourceWatch, type SourceWatchOptions } from "./watch.js";

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/** Run a subcommand against the current box and exit with its code. */
async function finish(run: (boxRoot: string) => Promise<number>): Promise<never> {
  try {
    process.exit(await run(await requireBoxRoot()));
  } catch (e) {
    console.error(`Error: ${errorMessage(e)}`);
    process.exit(1);
  }
}

export const sourceCommand = new Command("source").description("Run and read web data sources (cards in _config/sources/)");

sourceCommand
  .command("run <name>")
  .description("Run a source once: read the site and update its store")
  .option("--dry-run", "Store nothing; print the changes this run would make")
  .option("--recipe <recipe>", "With --dry-run: run this recipe in place of the card's")
  .action((name: string, options: SourceRunOptions) => finish((boxRoot) => runSourceRun(boxRoot, { name, options, env: process.env, launch: launchRecipe })));

sourceCommand
  .command("changes <name>")
  .description("Print a source's change lines as JSONL (no position kept; a schedule uses `watch`)")
  .option("--after <seq>", "Only changes after this sequence number")
  .option("--kind <kind>", "added, changed, gone, ended, returned or status (repeatable)", collect, [])
  .action((name: string, options: SourceChangesOptions) => finish((boxRoot) => runSourceChanges(boxRoot, { name, options })));

sourceCommand
  .command("watch <name> [command...]")
  .description("Pipe the change lines since this schedule's last run to a command; the position moves only when the command exits 0")
  .option("--kind <kind>", "Only these change kinds (repeatable)", collect, [])
  .option("--or-skip", "Exit 75 when there is nothing to pass, writing the reason to $BBX_DEFER_FILE when set")
  .action((...[name, command, options]: [string, string[], SourceWatchOptions]) => finish((boxRoot) => runSourceWatch(boxRoot, { name, command, options, env: process.env })));
