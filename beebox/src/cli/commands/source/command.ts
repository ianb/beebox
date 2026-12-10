/**
 * bbx source: run and read the box's web data sources. A source is a card in
 * `_config/sources/`; its records live in the store beside it. See
 * plan:web-data-sources (Track C).
 */

import { Command } from "commander";
import { requireBoxRoot } from "../../../lib/paths/core.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { runSourceCreate, runSourceStop, type SourceCreateOptions } from "./create.js";
import { launchRecipe } from "./recipe-launch.js";
import { runSourceChanges, type SourceChangesOptions } from "./changes.js";
import { runSourceRun, type SourceRunOptions } from "./run.js";
import { runSourceTest } from "./test.js";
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
  .option("--match <text>", "Only record changes whose data contains this text, case ignored; field=text tests one field (repeatable: any of)", collect, [])
  .option("--each", "Run the command once per change, with BBX_CHANGE_* and BBX_RECORD_<FIELD> in its environment")
  .option("--or-skip", "Exit 75 when there is nothing to pass, writing the reason to $BBX_DEFER_FILE when set")
  .action((...[name, command, options]: [string, string[], SourceWatchOptions]) => finish((boxRoot) => runSourceWatch(boxRoot, { name, command, options, env: process.env })));

sourceCommand
  .command("create <name>")
  .description("Create a source card and the schedule card that runs it, and commit both")
  .option("--recipe <recipe>", "The recipe: a built-in (feed) or a trick name")
  .option("--param <key=value>", "One recipe param; the value is JSON when it parses as JSON (repeatable)", collect, [])
  .option("--params-json <json>", "All recipe params as one JSON object")
  .option("--every <duration>", "Cadence: 15m, 1h, 6h, 1d")
  .option("--cron <expression>", "Cadence as a cron expression")
  .option("--until <date>", "Stop running after this date")
  .option("--on-demand", "No schedule: the source runs only when `bbx source run` is called")
  .option("--schema <name>", "Record schema name, when the recipe has no default")
  .option("--returns <meaning>", "recent or full-set, when the recipe has no default")
  .option("--ends <field>", "A date field of the record: a record past it that leaves has ended, not gone")
  .option("--session <label>", "The login in the box browser this source needs")
  .option("--account <name>", "Whose login the source expects")
  .option("--body <text>", "What the source is for and who asked, in plain words")
  .action((name: string, options: SourceCreateOptions) => finish((boxRoot) => runSourceCreate(boxRoot, { name, options })));

sourceCommand
  .command("stop <name>")
  .description("Stop a source: status stopped, schedule disabled, records kept")
  .option("--reason <text>", "Why, shown on the card")
  .action((name: string, options: { reason?: string }) => finish((boxRoot) => runSourceStop(boxRoot, { name, reason: options.reason })));

sourceCommand
  .command("test <name>")
  .description("Run the source's recipe against its recorded responses (fixtures/<case>/); stores nothing")
  .action((name: string) => finish((boxRoot) => runSourceTest(boxRoot, { name })));
