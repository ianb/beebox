// # Trick help
//
// Every trick declares how to call it as `export const usage = "..."`, a plain
// string literal beside `description`. `bbx` reads it from the source, so a
// help request never starts the script. An agent that tries
// `bbx trick <name> --help` on an unfamiliar trick gets its arguments, and the
// trick does not run.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PACKAGE_ROOT } from "../../../src/lib/package-root.js";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";
import { runPreCommitChecks } from "../../../src/cli/commands/validate/pre-commit.js";
import { validateHookPathsResult } from "../../../src/cli/validate-hook/command.js";
import { readTrickExport } from "../../../src/cli/lib/trick-info.js";
import { runTrick } from "../../../src/cli/lib/trick-launch.js";

function runTrickCli(cwd: string, args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(PACKAGE_ROOT, "dist/cli.mjs"), "trick", ...args], { cwd });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += String(d); });
    child.stderr.on("data", (d) => { stderr += String(d); });
    child.on("close", (code) => { resolve({ code, stdout, stderr }); });
  });
}

// A trick with help text. Running it leaves a marker file, so a test can tell
// whether the script started. A "fail" argument makes it exit 2.
const DOCUMENTED = `
import { writeFileSync } from "node:fs";
import { join } from "node:path";
export const description = "Tag every note in a folder";
export const usage = \`bbx trick tagger <folder> <tag>
  <folder>  place to scan
Writes: the tags field of each note.\`;
writeFileSync(join(process.env.BBX_BOX_ROOT, "ran.marker"), "ran");
process.exit(process.argv.includes("fail") ? 2 : 0);
`;

// The same trick without `usage`.
const UNDOCUMENTED = DOCUMENTED.replace(/export const usage = `[^`]*`;\n/, "");

const TRICK_PATH = "src/tricks/scripts/tagger/index.ts";

async function boxWithTrick(content: string): Promise<TmpBox> {
  const box = await makeTmpBox({ git: true });
  await box.write(TRICK_PATH, content);
  return box;
}

// ## A help request prints the usage and does not run the trick
//
// `--help`, `-h`, and `-- --help` (the form that used to reach the script) all
// behave the same way.
void test("A help request prints the usage and does not run the trick", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWithTrick(DOCUMENTED);
  const outputs: string[] = [];
  for (const args of [["tagger", "--help"], ["tagger", "-h"], ["tagger", "--", "--help"], ["-h", "tagger"]]) {
    const result = await runTrickCli(box.root, args);
    outputs.push(`${String(result.code)}|${result.stdout}`);
  }
  const expected = [
    "0|tagger — Tag every note in a folder",
    "",
    "  bbx trick tagger <folder> <tag>",
    "    <folder>  place to scan",
    "  Writes: the tags field of each note.",
    "",
  ].join("\n");
  t.check({ outputs, ran: existsSync(box.path("ran.marker")) }, {
    outputs: [expected, expected, expected, expected],
    ran: false,
  });
});

// ## `bbx trick --help` with no trick named works outside a box
//
// It prints the command's own help and reads no box, as it did when the
// command-line parser answered it.
void test("`bbx trick --help` with no trick named works outside a box", async (t) => {
  const outside = await runTrickCli(tmpdir(), ["--help"]);
  t.check({ code: outside.code, firstLine: outside.stdout.split("\n")[0], stderr: outside.stderr }, {
    code: 0,
    firstLine: "Usage: bbx trick [options] [name]",
    stderr: "",
  });
});

// ## A script argument that starts with `-h` is not a help request
//
// `-host` reaches the trick, which runs. Only a whole `-h` asks for help.
void test("A script argument that starts with `-h` is not a help request", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWithTrick(DOCUMENTED);
  const run = await runTrickCli(box.root, ["tagger", "--no-commit", "-host", "localhost"]);
  t.check({ code: run.code, stdout: run.stdout, ran: existsSync(box.path("ran.marker")) }, {
    code: 0,
    stdout: "",
    ran: true,
  });
});

// ## The listing shows each trick's usage, and says when one has none
void test("The listing shows each trick's usage, and says when one has none", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWithTrick(DOCUMENTED);
  await box.write("src/tricks/scripts/old/index.ts", 'export const description = "Written before the rule";\n');
  const listing = await runTrickCli(box.root, []);
  t.check(listing.stdout, [
    "Available tricks:",
    "",
    "  old — Written before the rule",
    "",
    "    (no help text: add `export const usage = \"...\"` to its index.ts)",
    "",
    "  tagger — Tag every note in a folder",
    "",
    "    bbx trick tagger <folder> <tag>",
    "      <folder>  place to scan",
    "    Writes: the tags field of each note.",
    "",
  ].join("\n"));
});

// ## A trick that exits non-zero gets one line, not its help
//
// A trick may exit non-zero on purpose: 75 skips a scheduled run. The line
// gives the status and the command that prints the help.
void test("A trick that exits non-zero gets one line, not its help", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWithTrick(DOCUMENTED);
  const failed = await runTrickCli(box.root, ["tagger", "--no-commit", "fail"]);
  t.check({ code: failed.code, stderr: failed.stderr }, {
    code: 2,
    stderr: 'Trick "tagger" exited with status 2. To see how to call it: bbx trick tagger --help\n',
  });
});

// ## A commit that adds or changes a trick without usage is rejected
//
// The check reads only staged tricks. A trick written before the rule, already
// committed and not touched, does not block an unrelated commit.
void test("A commit that adds or changes a trick without usage is rejected", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWithTrick(UNDOCUMENTED);
  execFileSync("git", ["add", "-A"], { cwd: box.root });
  const rejected = await runPreCommitChecks(box.root);

  // The old trick is committed past the hook, then an unrelated file is staged.
  execFileSync("git", ["commit", "-q", "--no-verify", "-m", "trick from before the rule"], { cwd: box.root });
  await box.write("_content/notes/Plan.doc.card", "---\ntitle: Plan\n---\nBody text\n");
  execFileSync("git", ["add", "-A"], { cwd: box.root });
  const unrelated = await runPreCommitChecks(box.root);

  // The check reads what is staged. Help added to the working copy but not
  // staged does not pass, because the commit would record the old content.
  await box.write(TRICK_PATH, `${UNDOCUMENTED}// touched\n`);
  execFileSync("git", ["add", "-A"], { cwd: box.root });
  await box.write(TRICK_PATH, DOCUMENTED);
  const fixedButUnstaged = await runPreCommitChecks(box.root);

  execFileSync("git", ["add", "-A"], { cwd: box.root });
  const documented = await runPreCommitChecks(box.root);

  t.check({
    rejected: { errorCount: rejected.errorCount, report: rejected.report },
    unrelated: unrelated.errorCount,
    fixedButUnstaged: fixedButUnstaged.errorCount,
    documented: documented.errorCount,
  }, {
    rejected: {
      errorCount: 1,
      report: "Trick: src/tricks/scripts/tagger/index.ts: the trick declares no help text. Add a plain string literal `export const usage = \"...\"` that lists its arguments and says what it writes. `bbx trick` and `bbx trick <name> --help` print it without running the trick.",
    },
    unrelated: 0,
    fixedButUnstaged: 1,
    documented: 0,
  });
});

// ## Writing a trick with the edit tools reports the missing usage at once
void test("Writing a trick with the edit tools reports the missing usage at once", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWithTrick(UNDOCUMENTED);
  const missing = await validateHookPathsResult([box.path(TRICK_PATH)]);
  await box.write(TRICK_PATH, DOCUMENTED);
  const present = await validateHookPathsResult([box.path(TRICK_PATH)]);
  // A file with the same tail somewhere else is not a trick; `bbx trick` never
  // looks there.
  await box.write("src/tools/tricks/scripts/tagger/index.ts", UNDOCUMENTED);
  const lookalike = await validateHookPathsResult([box.path("src/tools/tricks/scripts/tagger/index.ts")]);
  t.check({ missing, present, lookalike }, {
    lookalike: {
      feedback: null,
      hasErrors: false,
    },
    missing: {
      feedback: "src/tricks/scripts/tagger/index.ts: the trick declares no help text. Add a plain string literal `export const usage = \"...\"` that lists its arguments and says what it writes. `bbx trick` and `bbx trick <name> --help` print it without running the trick.",
      hasErrors: true,
    },
    present: {
      feedback: null,
      hasErrors: false,
    },
  });
});

// ## Usage is read as a plain literal in any quote style
//
// A computed value, a concatenation, an interpolated template, or a
// commented-out line cannot give the help text without running the file, so
// each counts as absent.
void test("Usage is read as a plain literal in any quote style", (t) => {
  t.check([
    readTrickExport('export const usage = "bbx trick a <x>";', "usage"),
    readTrickExport("export const usage = 'it\\'s <x>';", "usage"),
    readTrickExport("export const usage = `line one\n  line two`;", "usage"),
    readTrickExport('export const usage = "one\\ntwo";', "usage"),
    readTrickExport("export const usage = buildUsage();", "usage"),
    readTrickExport('export const description = "d";', "usage"),
    readTrickExport('// export const usage = "commented out";', "usage"),
    readTrickExport('export const usage = "first part " + rest;', "usage"),
    readTrickExport("export const usage = `bbx trick a ${flags}`;", "usage"),
    readTrickExport('export const usage = "no semicolon"\nconsole.log(1);', "usage"),
    readTrickExport('export const usage: string = "annotated"; // how to call it', "usage"),
    readTrickExport('export const usage = "first line\\n"\n  + rest;', "usage"),
  ], [
    "bbx trick a <x>",
    "it's <x>",
    "line one\n  line two",
    "one\ntwo",
    "",
    "",
    "",
    "",
    "",
    "no semicolon",
    "annotated",
    "",
  ]);
  t.end();
});

// ## A trick whose process never started has no exit status
//
// The launcher throws, so `bbx trick` can tell it from a trick that ran and
// exited 1. Here the working directory does not exist.
void test("A trick whose process never started has no exit status", async (t) => {
  const box = await boxWithTrick(DOCUMENTED);
  t.teardown(() => box.cleanup());
  await t.checkThrows(
    () => runTrick({ boxRoot: box.root, tricksDir: box.path("no-such-dir"), name: "tagger", entryPoint: box.path(TRICK_PATH), args: [] }),
    `TrickStartError: Trick "tagger" could not be started: spawn ${process.execPath} ENOENT`,
  );
});
