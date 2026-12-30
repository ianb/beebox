/**
 * bbx source: run and read the box's web data sources. A source is a card in
 * `_config/sources/`; its records live in the store beside it. See
 * plan:web-data-sources (Track C).
 */

import { Command } from "commander";
import { requireBoxRoot } from "../../../lib/paths/core.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { exitAfterOutput, tolerateClosedOutput } from "../../lib/exit-after-output.js";
import { runSourceCreate, runSourceStart, runSourceStop, type SourceCreateOptions } from "./create.js";
import { runSourceDue, type SourceDueOptions } from "./due.js";
import { runSourceMark } from "./mark.js";
import { runSourceList, runSourceRecords, runSourceStatus, type SourceRecordsOptions } from "./read.js";
import { launchRecipe } from "./recipe-launch.js";
import { runSourceChanges, type SourceChangesOptions } from "./changes.js";
import { runSourceRun, type SourceRunOptions } from "./run.js";
import { runSourceRender } from "./render-page.js";
import { runSourceTell, type SourceTellOptions } from "./tell.js";
import { runSourceTest } from "./test.js";
import { runSourceWatch, type SourceWatchOptions } from "./watch.js";

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/** Run a subcommand against the current box and exit with its code, once its output has left the process. */
async function finish(run: (boxRoot: string) => Promise<number>): Promise<never> {
  tolerateClosedOutput();
  let code: number;
  try {
    code = await run(await requireBoxRoot());
  } catch (e) {
    console.error(`Error: ${errorMessage(e)}`);
    code = 1;
  }
  return exitAfterOutput(code);
}

export const sourceCommand = new Command("source").description("Run and read web data sources (cards in _config/sources/)");

sourceCommand
  .command("run <name>")
  .description("Run a source once: read the site and update its store. Exits 75 when the read worked and nothing changed")
  .option("--dry-run", "Store nothing; print the changes this run would make")
  .option("--recipe <recipe>", "With --dry-run: run this recipe in place of the card's")
  .option("--rebaseline", "Archive the store first: this run stores what is there as a new baseline and announces nothing")
  .option("--accept-drop [target]", "You looked at the site and most of its records really are gone: believe this read of the target (no name for a source without targets). Needs --remaining")
  .option("--remaining <n>", "With --accept-drop: how many records the site shows now; a read with fewer is not believed")
  .action((name: string, options: SourceRunOptions) => finish((boxRoot) => runSourceRun(boxRoot, { name, options, env: process.env, launch: launchRecipe })));

sourceCommand
  .command("changes <name>")
  .description("Print a source's change lines as JSONL, and on stderr the position to save and pass as --after next time (a schedule uses `watch`)")
  .option("--after <position>", "Only changes after this position")
  .option("--json", "Print one object: { position, gap, changes }")
  .option("--kind <kind>", "added, changed, gone, ended, returned or status (repeatable)", collect, [])
  .action((name: string, options: SourceChangesOptions) => finish((boxRoot) => runSourceChanges(boxRoot, { name, options })));

sourceCommand
  .command("watch <name> [command...]")
  .description("Pipe the change lines since this schedule's last run to a command; the position moves only when the command exits 0")
  .option("--kind <kind>", "Only these change kinds (repeatable)", collect, [])
  .option("--match <text>", "Only record changes whose data contains this text, case ignored; field=text tests one field (repeatable: any of)", collect, [])
  .option("--each", "Run the command once per change, with BBX_CHANGE_* and BBX_RECORD_<FIELD> in its environment")
  .option("--or-skip", "Exit 75 when there is nothing to pass, writing the reason to $BBX_DEFER_FILE when set")
  .option("--dry-run", "Try the command: bbx notify prints and sends nothing, and the position is not kept. With nothing waiting, the latest matching change (or a stored record) is used")
  .option("--after <position>", "Pass no change up to this position (bbx source status prints the current one)")
  .option("--max <n>", "Pass at most this many changes in one run, after the filters; over it nothing is passed and the person is told once (default 50 with --each, else 500)")
  .action((...[name, command, options]: [string, string[], SourceWatchOptions]) => finish((boxRoot) => runSourceWatch(boxRoot, { name, command, options, env: process.env })));

sourceCommand
  .command("create <name>")
  .description("Create a source card and the schedule card that runs it, and commit both")
  .option("--recipe <recipe>", "The recipe: a built-in (feed) or a trick name")
  .option("--param <key=value>", "One recipe param; the value is JSON when it parses as JSON (repeatable)", collect, [])
  .option("--params-json <json>", "All recipe params as one JSON object")
  .option("--every <duration>", "Cadence: 15m, 1h, 6h, 1d")
  .option("--cron <expression>", "Cadence as a cron expression, on the server's clock unless --timezone is given")
  .option("--timezone <zone>", "The IANA time zone the cadence is in, such as America/Chicago")
  .option("--until <date>", "Stop running after this date")
  .option("--retain-age <duration>", "Keep a record for this long after it leaves the site, such as 90d")
  .option("--retain-count <n>", "Keep at most this many records; those still on the site come first")
  .option("--retain-all", "Keep every record, however long ago it left")
  .option("--on-demand", "No schedule: the source runs only when `bbx source run` is called")
  .option("--schema <name>", "Record schema name, when the recipe has no default")
  .option("--returns <meaning>", "recent or full-set, when the recipe has no default")
  .option("--ends <field>", "A date field of the record: a record past it that leaves has ended, not gone")
  .option("--session <label>", "The login in the box browser this source needs")
  .option("--account <name>", "Whose login the source expects")
  .option("--body <text>", "What the source is for and who asked, in plain words")
  .action((name: string, options: SourceCreateOptions) => finish((boxRoot) => runSourceCreate(boxRoot, { name, options })));

sourceCommand
  .command("start <name>")
  .description("Start a source that is building or stopped: failures get a response, watches send for real")
  .action((name: string) => finish((boxRoot) => runSourceStart(boxRoot, name)));

sourceCommand
  .command("stop <name>")
  .description("Stop a source: status stopped, schedule disabled, records kept")
  .option("--reason <text>", "Why, shown on the card")
  .action((name: string, options: { reason?: string }) => finish((boxRoot) => runSourceStop(boxRoot, { name, reason: options.reason })));

sourceCommand
  .command("test <name>")
  .description("Run the source's recipe against its recorded responses (fixtures/<case>/); stores nothing")
  .option("--recipe <recipe>", "Test this recipe (a repair candidate) with the source's params, in place of the card's")
  .action((name: string, options: { recipe?: string }) => finish((boxRoot) => runSourceTest(boxRoot, { name, recipe: options.recipe })));

sourceCommand
  .command("render <url>")
  .description("Read a page after its scripts ran (in the page reader, not the box browser) and save the HTML to _tmp/sources/ to study")
  .option("--wait-for <selector>", "Wait for this CSS selector before reading")
  .action((url: string, options: { waitFor?: string }) => finish((boxRoot) => runSourceRender(boxRoot, { url, waitFor: options.waitFor })));

sourceCommand
  .command("list")
  .description("Every source: status, latest result, when it was last read")
  .option("--json", "Print the summaries as JSON")
  .action((options: { json?: boolean }) => finish((boxRoot) => runSourceList(boxRoot, { json: options.json === true })));

sourceCommand
  .command("status <name>")
  .description("One source: what is failing and since when, each target, the latest runs")
  .option("--json", "Print the summary as JSON")
  .action((name: string, options: { json?: boolean }) => finish((boxRoot) => runSourceStatus(boxRoot, { name, json: options.json === true })));

sourceCommand
  .command("records <name>")
  .description("Print the stored records as JSONL after a header line with asOf and the latest result")
  .option("--id <id>", "Only this record")
  .option("--at <time>", "The records as they stood at this time")
  .option("--include-gone", "Also records that left the site and are kept by retention")
  .option("--marks", "Add each record's marks (seen, dismissed, starred)")
  .option("--max-age <duration>", "Exit 3 (cannot tell) when the source was last read longer ago than this")
  .action((name: string, options: SourceRecordsOptions) => finish((boxRoot) => runSourceRecords(boxRoot, { name, options })));

sourceCommand
  .command("mark <name> <id> <mark>")
  .description("Mark a record seen, dismissed or starred, and commit the mark")
  .option("--clear", "Remove the mark")
  .action((...[name, id, mark, options]: [string, string, string, { clear?: boolean }]) => finish((boxRoot) => runSourceMark(boxRoot, { name, id, mark, clear: options.clear === true })));

sourceCommand
  .command("due <name> [command...]")
  .description("Run a command once for each stored record whose date field falls within a window (a reminder before a due date)")
  .option("--field <name>", "The record's date field")
  .option("--within <duration>", "How far ahead to look, such as 2d")
  .option("--max-age <duration>", "Exit 3 (cannot tell) when the source was last read longer ago than this")
  .option("--or-skip", "Exit 75 when nothing was due, writing the reason to $BBX_DEFER_FILE when set")
  .option("--dry-run", "Try the command: bbx notify prints and sends nothing, and what was delivered is not remembered")
  .action((...[name, command, options]: [string, string[], SourceDueOptions]) => finish((boxRoot) => runSourceDue(boxRoot, { name, command, options, env: process.env })));

sourceCommand
  .command("tell <name> <title>")
  .description("Tell the person how a source's failure ended: a notice that opens its card, and the failure counts as answered (for the agent woken to repair it)")
  .requiredOption("--body <text>", "What happened, in plain words")
  .option("--target <target>", "Only this target's failure; without it, every failure an agent was woken for")
  .action((...[name, title, options]: [string, string, SourceTellOptions]) => finish((boxRoot) => runSourceTell(boxRoot, { name, title, options })));
