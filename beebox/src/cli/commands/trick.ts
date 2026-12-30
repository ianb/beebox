/**
 * bbx trick - Run box-local agent-authored scripts.
 *
 * Tricks are TypeScript scripts in `<tricksDir>/scripts/<name>/index.ts`,
 * where `tricksDir` is `boxCodePaths(shape).tricksDir` — `boxRoot/src/tricks`
 * (the box's one root).
 * The agent writes them; they're only callable from within the box.
 *
 * Scripts run as subprocesses via tsx with their own package context,
 * so they can install and import their own npm dependencies.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Command } from "commander";
import { requireBoxRoot } from "../../lib/paths/core.js";
import { stageAndCommitPaths } from "../../lib/git/core/operations.js";
import { changedDirtyPaths, snapshotDirtyPaths, type DirtySnapshot } from "../../lib/git/dirty-snapshot.js";
import { boxCodePaths, boxCodePathsRelativeToBoxRoot, getBoxShape } from "../../lib/box-shape.js";
import { readTrickSecrets } from "../lib/trick-secrets.js";
import { runTrick } from "../lib/trick-launch.js";
import { discoverTricks, formatTrickHelp, isHelpArg, readTrickInfo } from "../lib/trick-info.js";
import { BOX_PACKAGE_DOCS } from "../../core/docs-gen/shared.js";

/**
 * Commit the paths the trick changed: those dirty now that were clean before
 * the run, or whose content differs from the `before` snapshot. Edits that
 * were already uncommitted when the trick started stay uncommitted, and output
 * that git ignores commits nothing.
 */
async function commitTrickChanges(
  { boxRoot, trickName, before }: { boxRoot: string; trickName: string; before: DirtySnapshot },
): Promise<void> {
  const paths = changedDirtyPaths(before, await snapshotDirtyPaths(boxRoot));
  const committed = await stageAndCommitPaths(boxRoot, {
    paths,
    excludeOversized: true,
    message: `Auto-commit changes from trick: ${trickName}`,
    trailers: { "Run-By": `trick/${trickName}` },
  });
  if (committed !== null) console.log(`Committed ${String(paths.length)} path(s) changed by trick "${trickName}".`);
}

export const trickCommand = new Command("trick")
  .description("Run box-local agent-authored scripts (tricks)")
  .argument("[name]", "Trick to run")
  .option("--check-secrets", "Validate all trick secret declarations without running a trick")
  .option("--no-commit", "Leave the trick's changes uncommitted")
  // Help is answered here, from the trick's source, and never reaches the
  // script: a trick that ignores `--help` would otherwise run for real.
  .helpOption(false)
  // `-h` is matched below as a whole argument. Declared here it would also
  // swallow the front of a script argument such as `-host`.
  .option("--help", "With a trick name, print that trick's help text without running it (also -h)")
  .allowUnknownOption(true)
  .allowExcessArguments(true)
  .action(async function (this: Command, firstArg: string | undefined) {
    const options = this.opts<{ checkSecrets?: boolean; commit: boolean; help?: boolean }>();
    // `-h`, and `--help` after `--`, arrive in the passthrough args. A leading
    // `-h` takes the name's position.
    const wantsHelp = options.help === true || this.args.some(isHelpArg);
    const name = firstArg !== undefined && isHelpArg(firstArg) ? this.args.find((arg) => !isHelpArg(arg)) : firstArg;
    if (wantsHelp && !name) {
      this.outputHelp();
      return;
    }
    const boxRoot = await requireBoxRoot();
    const shape = await getBoxShape(boxRoot);
    const tricksDir = boxCodePaths(shape).tricksDir;
    // The relative "tricks/scripts" (or "../src/tricks/scripts" for a
    // package box) shown in user-facing messages below, expressed from the
    // agent's actual cwd (boxRoot).
    const relScriptsDir = `${boxCodePathsRelativeToBoxRoot(shape).tricksDir}/scripts`;

    if (options.checkSecrets) {
      try {
        const tricks = await discoverTricks(tricksDir);
        for (const trick of tricks) await readTrickSecrets(path.dirname(trick.entryPoint));
        console.log(`Validated secret declarations for ${String(tricks.length)} trick(s).`);
      } catch (error) {
        console.error(error instanceof Error ? error.message : "Could not validate trick secrets");
        process.exitCode = 1;
      }
      return;
    }

    if (!name) {
      // List available tricks
      const tricks = await discoverTricks(tricksDir);
      if (tricks.length === 0) {
        console.log("No tricks found.");
        console.log("");
        console.log(`Create one at ${relScriptsDir}/<name>/index.ts`);
        console.log(`See ${BOX_PACKAGE_DOCS}/tricks.md for details.`);
        return;
      }

      console.log("Available tricks:");
      console.log("");
      console.log(tricks.map((trick) => formatTrickHelp(trick).split("\n").map((line) => `  ${line}`.trimEnd()).join("\n")).join("\n\n"));
      return;
    }

    // Run the named trick
    const entryPoint = path.join(tricksDir, "scripts", name, "index.ts");
    try {
      await fs.access(entryPoint);
    } catch (_e) {
      // fs.access throws only because the entry point is absent; the
      // not-found message below is the meaningful handling of that.
      console.error(`Trick not found: ${name}`);
      console.error(`Expected: ${relScriptsDir}/${name}/index.ts`);
      process.exitCode = 1;
      return;
    }

    // Read before the run: a trick that fails may have rewritten its own source.
    const help = formatTrickHelp(await readTrickInfo(name, entryPoint));
    if (wantsHelp) {
      console.log(help);
      return;
    }

    // Collect remaining args after the trick name
    const trickArgs = this.args.slice(1);

    // Snapshot before the run so the commit afterwards can leave out edits
    // that were already uncommitted.
    const before = options.commit ? await snapshotDirtyPaths(boxRoot) : null;

    let exitCode: number;
    try {
      exitCode = await runTrick({ boxRoot, tricksDir, name, entryPoint, args: trickArgs });
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Could not prepare trick secrets");
      console.error(`\nTrick "${name}" did not start. Its help:\n\n${help}`);
      process.exitCode = 1;
      return;
    }
    if (exitCode !== 0) {
      // The trick ran and chose this status (75 is a skipped schedule run), so
      // its own output says why; name the help without printing it.
      console.error(`Trick "${name}" exited with status ${String(exitCode)}. To see how to call it: bbx trick ${name} --help`);
      process.exitCode = exitCode;
      return;
    }

    if (before !== null) await commitTrickChanges({ boxRoot, trickName: name, before });
  });
