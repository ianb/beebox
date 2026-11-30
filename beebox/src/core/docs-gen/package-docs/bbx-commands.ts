/**
 * Generator for the `bbx` command reference doc (bbx-commands.md in the package docs).
 *
 * Pure function: the static command prose is assembled here, with the
 * auto-generated "Available Templates" listing interleaved. Split out of
 * generate-docs-content.ts to keep each file under the line limit.
 */

import { BOX_PACKAGE_DOCS } from "../shared.js";
import { z } from "zod";
import { getBuiltinTemplates } from "../../../templates-registry.js";
import { bbxCommandsScheduling } from "./bbx-commands-scheduling.js";
import { bbxCommandsConnectors } from "./bbx-commands-connectors.js";
import { bbxCommandsSearch } from "./bbx-commands-search.js";
import { bbxCommandsMachine } from "./bbx-commands-machine.js";

/**
 * Lead-in prose + `bbx create` section for the bbx command reference.
 */
function bbxCommandsIntro(): string[] {
  return [
    "# bbx Command Reference",
    "",
    "These are the `bbx` commands most relevant to agents working in a box.",
    "",
    "## bbx template",
    "",
    "When `bbx health` or `bbx status` reports a parked update, use its box-relative path:",
    "",
    "```bash",
    "bbx template diff _config/intake.guide.card",
    "bbx template accept _config/intake.guide.card",
    "```",
    "",
    "`diff` shows local, parked upstream, and last stock. Older tracker entries retain only the stock hash, so exact last stock may be unavailable. Inspect learned or box-specific content before `accept`, which replaces the local file. To keep or combine local content, edit the local file and run `bbx template resolve <path>`. This records the reviewed upstream version and clears the park, so the same version will not park again. Later upstream revisions can still park. The installer merges separate edits automatically when it has a last-stock snapshot; conflicts remain parked for judgment.",
    "",
    "## bbx create",
    "",
    "Create a new card from a template.",
    "",
    "```",
    "bbx create <path> [options]",
    "```",
    "",
    "The card type is inferred from the filename (e.g., `my-question.question.card` → question template).",
    "",
    "**Options:**",
    "- `<path> [key=value ...]` — the card's path, then the template's arguments as `key=value` pairs (see the examples)",
    "- `-t, --template <name>` — Override the template (usually inferred from the card type in the filename)",
    "- `-a, --attachment <path>` — Path to an attachment file",
    "- `--commit` — Commit the new card immediately",
    "- `--list-templates` — List every template this box can use",
    "- `--describe-template <name>` — Show a template's arguments",
    "",
    "**Examples:**",
    "```bash",
    "# Create a doc",
    'bbx create _content/inbox/my-note.doc.card title="Check the logs" body="Remember to check the logs"',
    "",
    "# Create a yes/no question",
    "bbx create _bookkeeping/questions/confirm.question.card -t question-confirm \\",
    '  memo="The capture session is ready to archive" prompt="Archive it?"',
    "",
    "# Create a scheduled script",
    'bbx create _config/schedules/check.scheduled-script.card runs="bbx engine wakeup" cron="0 6 * * *"',
    "```",
    "",
    "For array or structured frontmatter values, use **JSON** (`options='[\"Red\",\"Blue\"]'`)",
    "— JSON is the default for anything machine-set. **Two-step pattern:** for a",
    "complex card, `bbx create` a minimal one, then edit it to fill in the details.",
    "",
    "`bbx create --list-templates` lists every template this box can use, its own",
    "included; the built-in ones are below.",
    "",
    "### Available Templates",
    "",
  ];
}

/**
 * The auto-generated "Available Templates" listing for `bbx create`.
 */
function bbxCommandsTemplates(): string[] {
  const lines: string[] = [];
  // Built-in only: this doc ships in the package, so a box's own templates
  // must not leak into it (they are listed in that box's agent guide).
  for (const t of getBuiltinTemplates()) {
    lines.push(`#### ${t.name}`);
    lines.push("");
    lines.push(t.description);
    lines.push("");
    lines.push(`Card types: ${t.cardTypes.join(", ")}`);
    lines.push("");

    const shape = t.argsSchema.shape;
    const argEntries = Object.entries(shape);
    if (argEntries.length > 0) {
      lines.push("Arguments:");
      for (const [key, schema] of argEntries) {
        if (!(schema instanceof z.ZodType)) continue;
        const isOptional = schema.isOptional();
        const desc = schema.description ?? "";
        let line = `- \`${key}\``;
        if (isOptional) line += " (optional)";
        if (desc) line += ` — ${desc}`;
        lines.push(line);
      }
      lines.push("");
    }
  }
  return lines;
}

/**
 * Hand-written command sections: mv, rm, validate, view check, answer, contains, status, session, reactor, finish.
 */
function bbxCommandsCore(): string[] {
  return [
    "## bbx mv",
    "",
    "Move or rename a card, updating references in other cards.",
    "",
    "```",
    "bbx mv <source> <destination>",
    "```",
    "",
    "Use this instead of `git mv` or `mv` — it updates cross-references.",
    "",
    "It also rewrites any path that resolves exactly to the moved card (or into its `.attach/` folder) in every `.md` file, `AGENTS.md` included, even when the path is not a link: in a code span, a fenced block, or plain text. Relative paths stay relative, `/_content/…` and `_content/…` stay box-absolute. Paths in `.ts` files are not touched; check those by hand.",
    "",
    "**Examples:**",
    "```bash",
    "# File an inbox item into its permanent home",
    "bbx mv _content/inbox/Recipe.recipe.card _content/recipes/Recipe.recipe.card",
    "",
    "# Archive a processed item",
    "bbx mv _content/notes/Old_Note.doc.card _bookkeeping/archive/done/Old_Note.doc.card",
    "```",
    "",
    "## bbx rm",
    "",
    "Soft-delete a card by moving it to `_bookkeeping/trash/`.",
    "",
    "```",
    "bbx rm <path>",
    "```",
    "",
    "## bbx validate",
    "",
    "Validate a card against its schema.",
    "",
    "```",
    "bbx validate <path>",
    "```",
    "",
    "`<path>` is a card, a Markdown file, or a directory. A directory validates every card and Markdown",
    "file under it, skipping the same files a whole-box `bbx validate` skips.",
    "",
    "Validation already runs after every edit (a hook installed by `bbx engine init`) and on commit,",
    "so you rarely call this yourself; run it to re-check one card while debugging. Returns a",
    "non-zero exit code on failure.",
    "",
    "## bbx view check",
    "",
    "Render every agent-authored view (`views/<slug>.tsx`) in Node and report which fail.",
    "",
    "```",
    "bbx view check [--json]",
    "```",
    "",
    "Renders each view with real cards and reports which fail: `✓ <slug>`, `~ <slug>",
    "(partly checked)`, or `✗ <slug>` with the state and error, and `advice:` lines that do",
    "not fail it. Exits non-zero if any view fails. Run it after writing or changing a view;",
    "what it covers is in",
    `\`${BOX_PACKAGE_DOCS}/views.md\`, "Testing a View".`,
    "",
    "`bbx view states <slug>` prints the page path that opens each declared state, for",
    "`bbx browser open` and `bbx browser screenshot --card`.",
    "",
    "## bbx figure run",
    "",
    "Render canvas-loop figures headlessly: a transcript and an image of each snapshot frame, no browser.",
    "",
    "```",
    "bbx figure run [card...] [--events <file>] [--frames <n>] [--params name=value] [--date <YYYY-MM-DD>] [--out <dir>] [--input-frames] [--every <n>] [--scene [first]] [--json]",
    "bbx figure run --lib",
    "```",
    "",
    "With no card, every canvas-loop figure in the box outside the trash. `--lib` only type-checks the box's shared code (`src/lib/`) and runs no figure. Output goes to `_tmp/figure-run/…/out/`, which the next run replaces; `--out _tmp/<dir>` (one card) puts it in a new folder and refuses one that exists.",
    "A run captures each frame with a `snapshot` (the last frame when none ran; a frame identical to the capture before it reuses that PNG) and prints each label with its image path, the elapsed time and the render's peak memory.",
    "`--input-frames` also captures frame 0, the last frame and each input frame; `--every <n>` (default off) every Nth. Warnings and errors are printed; an error exits non-zero.",
    "It type-checks the entry and its imports first and does not run a sketch with a type error. `--scene` writes each captured frame's drawing as an outline into the transcript (`--scene first`: only the first).",
    "An `<entry stem>-events.json` beside the entry scripts input. To compare versions, run with `--out _tmp/cmp/<topic>-before` before the edit and `--out _tmp/cmp/<topic>-after` after it,",
    "with the same events, params and date. A run stopped for memory reflects the box's state; retrying at once stops again. See",
    `\`${BOX_PACKAGE_DOCS}/card-figure.md\`, "Checking a canvas-loop figure".`,
    "",
    "## bbx answer",
    "",
    "Answer a pending question card.",
    "",
    "```",
    "bbx answer <question> <answer>",
    "```",
    "",
    "`<answer>` is the answer text, or an option ID (`a`, `b`, `c`, …) for a select question.",
    "",
    "## bbx contains",
    "",
    "Maintain the `contains:` field across the box.",
    "",
    "```",
    "bbx contains list [--missing] [--stale] [--json]",
    "bbx contains update <card> --text \"...\"",
    "```",
    "",
    "If you edit content and the",
    "sentence still holds, `bbx contains update <card> --text \"...\"` clears the",
    "staleness flag; `bbx contains list --missing` / `--stale` shows which cards",
    "still need one written or refreshed.",
    "",
    "## bbx status",
    "",
    "Show a summary of the box state — item counts in each directory, git status, etc.",
    "",
    "```",
    "bbx status",
    "```",
    "",
    "## bbx session",
    "",
    "Read a past session's transcript (chats, wakeups, job runs).",
    "",
    "```",
    "bbx session [<id>] [--list] [--latest] [--dialogue-only] [--tool-report] [--since <when>]",
    "```",
    "",
    "`--list` to find recent sessions, `--latest` or `<id>` to view (`--dialogue-only` for just",
    "the conversation, `--tool-report` for tool usage, `--since 2d` for a",
    "window). To *search* a large transcript, spawn a subagent (Task tool) to",
    "read it and report back the relevant part instead of pulling the whole",
    "transcript into your own context.",
    "",
    "## bbx reactor",
    "",
    "Process all pending jobs in `_bookkeeping/jobs/`.",
    "",
    "```",
    "bbx reactor [--dry-run]",
    "```",
    "",
    "The reactor finds all `*.job.card` files in `_bookkeeping/jobs/`, spawns an agent session,",
    "and processes them according to each job type's instructions (from `.claude/rules/`).",
    "The agent calls `bbx finish` for each completed job.",
    "",
    "## bbx finish",
    "",
    "Complete a job by deleting its card file and committing the deletion.",
    "",
    "```",
    "bbx finish <job-file>",
    "```",
    "",
    "Call this after all work for a job is done and committed. It only handles the job card deletion.",
    "",
  ];
}

/**
 * Generate the bbx commands reference doc.
 */
export function generateBbxCommands(): string {
  const lines: string[] = [
    ...bbxCommandsIntro(),
    ...bbxCommandsTemplates(),
    ...bbxCommandsCore(),
    ...bbxCommandsSearch(),
    ...bbxCommandsScheduling(),
    ...bbxCommandsConnectors(),
    ...bbxCommandsMachine(),
  ];
  return lines.join("\n");
}
