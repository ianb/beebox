// # Procedure Engine
//
// Tests for the procedure engine — parsing definitions, executing steps,
// tracking state in run cards, and handling various step outcomes.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { startProcedure, resumeProcedure } from "../../../src/core/procedure/engine/core.js";
import { any, str } from "@ianbicking/tap-check/check";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { consoleLines } from "../../helpers/console-lines.js";
import { getLog } from "../../../src/lib/git/core/operations.js";
import { parseProcedureRun } from "../../../src/schemas/procedure-run.js";
import type { ProcedureRun } from "../../../src/schemas/procedure-run.js";
import type { Result } from "../../../src/shared/result.js";
import type { TmpBox } from "../../helpers/test-helpers.js";
import type { ProcedureOptions } from "../../../src/core/procedure/engine-types.js";

/** A shell list item for a YAML `shells:` block. */
const shells = (script: string) =>
  `      shells:\n        - |\n${script.split("\n").map((l: string) => `          ${l}`).join("\n")}\n`;

/**
 * One procedure step as YAML. `run`, `precheck` and `validate` are shell scripts;
 * `severity` goes with `validate`; `agent` is a prompt for an agent run phase.
 */
function step(id: string, { precheck, run, validate, severity, agent }: { precheck?: string; run?: string; validate?: string; severity?: string; agent?: string }) {
  return [
    `  - id: ${id}\n    description: Step ${id}\n`,
    precheck === undefined ? "" : `    precheck:\n${shells(precheck)}`,
    agent === undefined ? `    run:\n${shells(run ?? "")}` : `    run:\n      agents:\n        - prompt: ${agent}\n`,
    validate === undefined ? "" : `    validate:\n      severity: ${severity}\n${shells(validate)}`,
  ].join("");
}

/** A procedure card. */
const procedure = (name: string, steps: string[]) =>
  `---\nname: ${name}\ndescription: Procedure ${name}\nsteps:\n${steps.join("")}---\n`;

/** A throwaway git box holding the procedure cards (name -> card text), passed to `fn`. */
async function withBox<T>(cards: Record<string, string>, fn: (box: TmpBox) => Promise<T>): Promise<T> {
  const box = await makeTmpBox({ git: true });
  try {
    for (const [name, text] of Object.entries(cards)) await box.write(`_config/procedures/${name}.procedure.card`, text);
    await box.write("_bookkeeping/output/.gitkeep", "");
    box.commitAll("Add procedures");
    return await fn(box);
  } finally {
    await box.cleanup();
  }
}

const git = (box: TmpBox, ...args: string[]) =>
  execFileSync("git", args, { cwd: box.root, encoding: "utf-8" }).split("\n").filter((line) => line !== "");

/** A procedure context whose output lines are collected in `lines`. */
const contextFor = (box: TmpBox) => {
  const lines: string[] = [];
  return { lines, ctx: { boxRoot: box.root, writeLine: (l: string) => { lines.push(l); }, write: () => {} } };
};

/** File names the procedures created under `_bookkeeping/output`. */
const outputsOf = async (box: TmpBox) =>
  (await box.list("_bookkeeping/output")).split("\n").filter((f) => f && !f.endsWith(".gitkeep")).map((f) => f.split("/").pop());

/** The run dir for procedure `name` (null before any run). */
const runDirOf = async (box: TmpBox, name: string) =>
  (await box.list("_bookkeeping/procedure/runs")).split("\n").find((f) => f.includes(`${name}_`)) ?? null;

/** The run dir for procedure `name`; fails the test when there is none. */
const requireRunDir = async (box: TmpBox, name: string): Promise<string> => {
  const dir = await runDirOf(box, name);
  assert.ok(dir !== null);
  return dir;
};

/** The value of a successful result; fails the test on an error. */
function valueOf<T, E>(result: Result<T, E>): T {
  assert.ok(result.ok);
  return result.value;
}

/** The parsed run card for procedure `name` (null before any run). */
async function runCardOf(box: TmpBox, name: string) {
  const dir = await runDirOf(box, name);
  return dir ? parseProcedureRun(await box.read(`${dir}/run.procedure-run.card`)) : null;
}

/**
 * Start procedure `name` from `card` (null: no such card) on a fresh box and report what happened:
 * `ok`/`error`/`status` of the result, output `lines`, the files created under
 * `_bookkeeping/output`, the parsed run card (null if none) and the commit count.
 */
async function startOn(name: string, card: string | null) {
  return startOnWith({ name, card });
}

/** `startOn` with the start options, for the cases that pass some. */
async function startOnWith(spec: { name: string; card: string | null; options?: ProcedureOptions }) {
  const { name, card, options } = spec;
  return withBox(card === null ? {} : { [name]: card }, async (box) => {
    const { ctx, lines } = contextFor(box);
    const result = await startProcedure({ ctx, procedureNameOrPath: name, options: options ?? {} });
    return {
      ok: result.ok,
      error: result.ok ? undefined : result.error.message,
      status: result.ok ? valueOf(result).status : undefined,
      lines,
      files: await outputsOf(box),
      run: await runCardOf(box, name),
      runsListing: await box.list("_bookkeeping/procedure/runs"),
      commits: (await getLog(box.root)).length,
    };
  });
}

/** Per-step statuses of a run card as "id=status, ..." */
const stepStatuses = (run: ProcedureRun | null) => (run?.steps ?? []).map((s) => `${s.id}=${s.status}`).join(", ");

// ## Shell-only procedure: happy path
//
// A procedure with a single shell step runs to completion. The engine
// creates a run directory, commits at each phase boundary, and records
// results in the run card.
void test("A procedure with a single shell step runs to completion.", async (t) => {
  const r = await startOn("greet", procedure("greet", [
    step("hello", { run: 'echo "Hello from procedure" > _bookkeeping/output/greeting.txt' }),
  ]));
  t.check(({ ok: r.ok, files: r.files, outcome: r.run?.outcome, steps: stepStatuses(r.run) }), {
    ok: true,
    files: [
      "greeting.txt",
    ],
    outcome: "completed",
    steps: "hello=completed",
  });
});

// ## Precheck skip
//
// When a precheck exits with `$CHECK_SKIP`, the step is skipped — not
// failed. The procedure continues to the next step, and the skipped step's
// shell never ran. A precheck that printed nothing reports its exit code as a
// number, in plain text.
void test("When a precheck exits with $CHECKSKIP, the step is skipped — not failed.", async (t) => {
  const r = await startOn("maybe", procedure("maybe", [
    step("skipped", { precheck: "exit $CHECK_SKIP", run: 'echo "SHOULD NOT RUN" > _bookkeeping/output/bad.txt' }),
    step("runs", { run: 'echo "OK" > _bookkeeping/output/good.txt' }),
  ]));
  t.check(({ ok: r.ok, skipLine: r.lines.find((l) => l.includes("Skipped:")), files: r.files, steps: stepStatuses(r.run) }), {
    ok: true,
    skipLine: "  Skipped: precheck exit 75",
    files: [
      "good.txt",
    ],
    steps: "skipped=skipped, runs=completed",
  });
});

// ## No-op run leaves nothing behind
//
// When every step skips, the run was a no-op: the run directory is removed
// at completion and no commits are made. Provenance for no-op ticks lives in
// scheduler.jsonl, not in a dir-per-nothing. Commits are only init plus the
// procedure card itself.
void test("When every step skips, the run was a no-op:", async (t) => {
  const r = await startOn("idle", procedure("idle", [
    step("first", { precheck: 'echo "nothing new"; exit $CHECK_SKIP', run: 'echo "NEVER" > _bookkeeping/output/never.txt' }),
    step("second", { precheck: "exit $CHECK_SKIP", run: 'echo "ALSO NEVER" > _bookkeeping/output/also.txt' }),
  ]));
  t.check(({ ok: r.ok, status: r.status, runsListing: r.runsListing, commits: r.commits }), {
    ok: true,
    status: "skipped",
    runsListing: "_bookkeeping/procedure/runs/.gitkeep",
    commits: 2,
  });
});

// ## A failing precheck stops the procedure
//
// When a precheck exits with a non-zero, non-skip code, the step fails
// and the procedure halts — later steps don't run, and neither does the failed
// step's own run phase. The precheck's stdout is captured on the run card so the
// reason is inspectable after the fact.
void test("When a precheck exits with a non-zero, non-skip code, the step fails and the...", async (t) => {
  const r = await startOn("fail-early", procedure("fail-early", [
    step("broken", { precheck: 'echo "missing prerequisite: config not found"\nexit 1', run: 'echo "NEVER" > _bookkeeping/output/never.txt' }),
    step("after", { run: 'echo "ALSO NEVER" > _bookkeeping/output/also.txt' }),
  ]));
  const first = r.run?.steps[0];
  t.check(
    ({
      ok: r.ok,
      files: r.files,
      stepStatus: first?.status,
      precheckStatus: first?.precheck?.status,
      recordsReason: first?.precheck?.stdout?.includes("missing prerequisite"),
    }),
    {
    ok: false,
    files: [],
    stepStatus: "failed",
    precheckStatus: "fail",
    recordsReason: true,
  },
  );
});

// ## Validation with severity
//
// Validation shells run after the step's run phase. `severity="warn"`
// lets the procedure continue; `severity="abort"` stops it.
void test("Validation shells run after the step's run phase.", async (t) => {
  const warned = await startOn("validate", procedure("validate", [
    step("warned", { run: 'echo "did work" > _bookkeeping/output/work.txt', validate: 'echo "not ideal"; exit 1', severity: "warn" }),
    step("after-warn", { run: 'echo "still going" > _bookkeeping/output/still.txt' }),
  ]));
  const aborted = await startOn("abort", procedure("abort", [
    step("checked", { run: 'echo "ran" > _bookkeeping/output/ran.txt', validate: 'echo "bad output"; exit 1', severity: "abort" }),
    step("never", { run: 'echo "nope" > _bookkeeping/output/nope.txt' }),
  ]));
  t.check(
    ({
      warn: { ok: warned.ok, files: warned.files, validateStatus: warned.run?.steps.find((s) => s.id === "warned")?.validate?.status },
      abort: { ok: aborted.ok, files: aborted.files },
    }),
    {
    warn: {
      ok: true,
      files: [
        "still.txt",
        "work.txt",
      ],
      validateStatus: "warn",
    },
    abort: {
      ok: false,
      files: [
        "ran.txt",
      ],
    },
  },
  );
});

// ## A failing run shell fails the step
//
// A non-zero exit from a run-phase shell fails the step (it does not silently
// "complete") and halts the procedure. The failure detail — exit code plus both
// output streams — is recorded on the step's run record so `bbx procedure status`
// shows why.
void test("A non-zero exit from a run-phase shell fails the step (it does not silently \"...", async (t) => {
  const r = await startOn("runfail", procedure("runfail", [
    step("work", { run: 'echo "doing work"\necho "boom" >&2\nexit 3' }),
    step("after", { run: 'echo "nope" > _bookkeeping/output/nope.txt' }),
  ]));
  const detail = r.run?.steps[0]?.run?.stdout;
  t.check(
    ({
      ok: r.ok,
      error: r.error,
      files: r.files,
      stepStatus: r.run?.steps[0]?.status,
      outcome: r.run?.outcome,
      recordsExitCode: detail?.includes("exit 3"),
      recordsStderr: detail?.includes("boom"),
    }),
    {
    ok: false,
    error: "Procedure runfail failed at step: work",
    files: [],
    stepStatus: "failed",
    outcome: "failed",
    recordsExitCode: true,
    recordsStderr: true,
  },
  );
});

// ## Strict shell mode
//
// Shells run under `set -euo pipefail`. `-u` turns a reference to an unset
// variable (often a typo'd name) into a hard error instead of a silent empty
// expansion — surfaced as a clear `unbound variable` message.
//
// `pipefail` makes a pipeline fail when any stage fails, not just the last —
// so `false | cat` fails the step instead of masking the error behind `cat`'s
// success. Combined with `-e`, the script stops at the failing pipe, so the
// later command never ran.
void test("Shells run under set -euo pipefail.", async (t) => {
  const nounset = await startOn("nounset", procedure("nounset", [
    step("typo", { run: 'echo "count is $COUNNT"' }),
  ]));
  const pipe = await startOn("pipe", procedure("pipe", [
    step("piped", { run: 'false | cat\necho "reached" > _bookkeeping/output/reached.txt' }),
  ]));
  t.check(
    ({
      nounset: {
        ok: nounset.ok,
        stepStatus: nounset.run?.steps[0]?.status,
        mentionsUnbound: nounset.run?.steps[0]?.run?.stdout?.toLowerCase().includes("unbound variable"),
      },
      pipefail: { ok: pipe.ok, files: pipe.files, stepStatus: pipe.run?.steps[0]?.status },
    }),
    {
    nounset: {
      ok: false,
      stepStatus: "failed",
      mentionsUnbound: true,
    },
    pipefail: {
      ok: false,
      files: [],
      stepStatus: "failed",
    },
  },
  );
});

// ## Dry run previews without executing
void test("Dry run previews without executing", async (t) => {
  const r = await startOnWith({ name: "preview", card: procedure("preview", [
    step("first", { precheck: "true", run: 'echo "side effect" > _bookkeeping/output/effect.txt', validate: "true", severity: "warn" }),
    step("second", { agent: "Do something" }),
  ]), options: { dryRun: true } });
  t.check(
    // No side effects, and the output describes both steps
    ({
      ok: r.ok,
      files: r.files,
      mentionsSteps: ["first", "second"].map((id) => r.lines.some((l) => l.includes(id))),
    }),
    {
    ok: true,
    files: [],
    mentionsSteps: [
      true,
      true,
    ],
  },
  );
});

// ## Step filtering with --step
void test("Step filtering with --step", async (t) => {
  const r = await startOnWith({ name: "multi", card: procedure("multi", [
    step("alpha", { run: 'echo "a" > _bookkeeping/output/a.txt' }),
    step("beta", { run: 'echo "b" > _bookkeeping/output/b.txt' }),
  ]), options: { step: "beta" } });
  t.check(({ ok: r.ok, files: r.files }), {
    ok: true,
    files: [
      "b.txt",
    ],
  });
});

// ## Missing procedure and invalid --step return errors
//
// A name with no procedure card is an error mentioning "not found"; a `--step`
// that is not in the procedure is an error listing the available step ids.
void test("A name with no procedure card is an error mentioning \"not found\"; a --step th...", async (t) => {
  const warnings = consoleLines(t, "warn");
  const missing = await startOn("nonexistent", null);
  // The log names the card path the engine looked for, and why it could not open it:
  t.check(warnings(), [str`Procedure definition not accessible at ${any(String)}/_config/procedures/nonexistent.procedure.card: Error: ENOENT: no such file or directory, access '${any(String)}/_config/procedures/nonexistent.procedure.card'`]);
  const badStep = await startOnWith({ name: "steps", card: procedure("steps", [step("real", { run: "true" })]), options: { step: "fake" } });
  t.check(
    ({
      missing: [missing.ok, missing.error?.includes("not found")],
      badStep: [badStep.ok, badStep.error?.includes("real")],
    }),
    {
    missing: [
      false,
      true,
    ],
    badStep: [
      false,
      true,
    ],
  },
  );
});

// ## Finished runs carry an expires stamp
//
// At completion the engine stamps `expires` on the run card — completed-at
// plus 30 days for completed runs, 90 days for failed runs. `bbx procedure gc`
// deletes run dirs past their stamp; anyone can edit the attribute to pin or
// extend a specific run. `run-expiry` / `failed-run-expiry` attributes on the
// procedure definition override the defaults; "never" pins every run of that
// procedure.
void test("At completion the engine stamps expires on the run card — completed-at plus 3...", async (t) => {
  const dayMs = 24 * 60 * 60 * 1000;
  const expiry = async (name: string, card: string) => {
    const { ok, run } = await startOn(name, card);
    assert.ok(run?.expires !== undefined && run["completed-at"] !== undefined);
    const days = run.expires === "never" ? "never" : `${Math.round((Date.parse(run.expires) - Date.parse(run["completed-at"])) / dayMs)}d`;
    return `${ok ? "ok" : "failed"} ${run.outcome}, expires: ${days}`;
  };
  t.check(
    ({
      completed: await expiry("stamped", procedure("stamped", [step("work", { run: 'echo "did it" > _bookkeeping/output/did.txt' })])),
      failed: await expiry("doomed", procedure("doomed", [step("broken", { precheck: "exit 1", run: "true" })])),
      pinned: await expiry("keeper", `---\nname: keeper\nrun-expiry: never\ndescription: Procedure keeper\nsteps:\n${step("work", { run: 'echo "kept" > _bookkeeping/output/kept.txt' })}---\n`),
    }),
    {
    completed: "ok completed, expires: 30d",
    failed: "failed failed, expires: 90d",
    pinned: "ok completed, expires: never",
  },
  );
});

// ## Resume re-runs from the failed step, not the whole procedure
//
// When a run fails partway, `resumeProcedure` re-runs from the first
// not-yet-completed step in the same run dir/card. Earlier completed steps
// are not re-run; later pending steps execute for the first time.
//
// Here `beta`'s precheck is gated on a sentinel file. The first run fails at
// `beta` (`alpha` already completed, `gamma` never reached). After the
// sentinel is created, resuming completes the run — and `alpha`, which
// appends a marker each time it runs, is left untouched.
void test("When a run fails partway, resumeProcedure re-runs from the first not-yet-comp...", async (t) => {
  const staged = procedure("staged", [
    step("alpha", { run: 'echo "x" >> _bookkeeping/output/alpha-runs.txt' }),
    step("beta", { precheck: "test -f _bookkeeping/output/sentinel", run: 'echo "b" > _bookkeeping/output/b.txt' }),
    step("gamma", { run: 'echo "c" > _bookkeeping/output/c.txt' }),
  ]);
  const states = await withBox({ staged }, async (box) => {
    const { ctx } = contextFor(box);
    const alphaRuns = async () => (await box.read("_bookkeeping/output/alpha-runs.txt")).trim();
    const snapshot = async () => {
      const run = await runCardOf(box, "staged");
      return { outcome: run?.outcome, steps: stepStatuses(run), files: (await outputsOf(box)).filter((f) => f !== "sentinel").toSorted(), alphaRuns: await alphaRuns() };
    };

    // First run: halts at beta (sentinel missing).
    const first = await startProcedure({ ctx, procedureNameOrPath: "staged" });
    const afterFirst = { ok: first.ok, ...(await snapshot()) };

  // Fix the gating condition and resume.
    await box.write("_bookkeeping/output/sentinel", "");
    box.commitAll("Add sentinel");
    const resumed = await resumeProcedure({ ctx, runDir: await requireRunDir(box, "staged") });
    return { afterFirst, afterResume: { ok: resumed.ok, ...(await snapshot()) } };
  });
  t.check(states, {
    afterFirst: {
      ok: false,
      outcome: "failed",
      steps: "alpha=completed, beta=failed, gamma=pending",
      files: [
        "alpha-runs.txt",
      ],
      alphaRuns: "x",
    },
    afterResume: {
      ok: true,
      outcome: "completed",
      steps: "alpha=completed, beta=completed, gamma=completed",
      files: [
        "alpha-runs.txt",
        "b.txt",
        "c.txt",
      ],
      alphaRuns: "x",
    },
  });
});

// ## Resuming a completed run is a no-op
//
// Resuming an already-completed run changes nothing and reports success.
void test("Resuming an already-completed run changes nothing and reports success.", async (t) => {
  const noop = await withBox({ done: procedure("done", [step("only", { run: 'echo "done" > _bookkeeping/output/done.txt' })]) }, async (box) => {
    const { ctx } = contextFor(box);
    await startProcedure({ ctx, procedureNameOrPath: "done" });
    const result = await resumeProcedure({ ctx, runDir: await requireRunDir(box, "done") });
    return { ok: result.ok, outcome: (await runCardOf(box, "done"))?.outcome };
  });
  t.check(noop, {
    ok: true,
    outcome: "completed",
  });
});

// ## Resuming an inconclusive run reports the non-verdict, not "completed"
//
// Every step's work finished, so there is nothing to resume — but the run was
// never judged, and resume has no re-judging path. Reporting "completed / nothing
// to resume" would answer a question about the review with the state of the work.
// Instead it re-reports the standing non-verdict, read back out of the run card,
// which the CLI turns into the same stderr line and exit code `bbx procedure run`
// printed. The run card is left alone: an `inconclusive` run is never re-opened,
// so resume does not remove its outcome.
void test("Every step's work finished, so there is nothing to resume — but the run was n...", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  const dir = "_bookkeeping/procedure/runs/refresh-maps_2026-08-24T05-00-00";
  await box.write(`${dir}/run.procedure-run.card`, `---
procedure: _config/procedures/refresh-maps.procedure.card
outcome: inconclusive
started-at: 2026-08-24T05:00:00Z
completed-at: 2026-08-24T05:04:00Z
steps:
  - id: maps
    status: completed
    validate:
      status: inconclusive
      error: Review reached max turns (16) — the work was not judged.
      reason: max-turns
---
`);
  box.commitAll("An unjudged run");

  const { ctx } = contextFor(box);
  const result = await resumeProcedure({ ctx, runDir: dir });
  t.check(
    ({
      ok: result.ok,
      status: valueOf(result).status,
      inconclusive: valueOf(result).inconclusive,
      outcomeAfter: parseProcedureRun(await box.read(`${dir}/run.procedure-run.card`))?.outcome,
    }),
    {
    ok: true,
    status: "inconclusive",
    inconclusive: [
      {
        stepId: "maps",
        reason: "max-turns",
        detail: "reached max turns (16)",
      },
    ],
    outcomeAfter: "inconclusive",
  },
  );
});

// ## Resume with no runs returns an error
void test("Resume with no runs returns an error", async (t) => {
  const none = await withBox({}, async (box) => {
    const { ctx } = contextFor(box);
    const result = await resumeProcedure({ ctx });
    return { ok: result.ok, error: result.ok ? "" : result.error.message };
  });
  t.check(none, {
    ok: false,
    error: "No procedure run found to resume.",
  });
});

// ## Someone else's unfinished edit stays out of a run's commits
//
// The engine used to stage the whole box at every commit it made, so an edit
// a person had not finished went in as "Start procedure" or "[procedure] ..."
// (issue 2026-12-25-reactor-fallback-commit-takes-other-peoples-edits). What was
// uncommitted before the run stays so, unless a step changed it too. The run's own
// card is always committed.
void test("A run leaves edits that were uncommitted before it started", async (t) => {
  await withBox({ work: procedure("work", [
    step("write", { run: "echo mine > _bookkeeping/output/made.txt; echo more >> _content/both.md; echo more >> _content/begun-both.md" }),
  ]) }, async (box) => {
    for (const name of ["theirs", "both"]) await box.write(`_content/${name}.md`, "one\n");
    box.commitAll("notes");
    for (const name of ["theirs", "both", "begun", "begun-both"]) await box.write(`_content/${name}.md`, "one\nhalf a tho");
    const before = git(box, "rev-parse", "HEAD");
    valueOf(await startProcedure({ ctx: contextFor(box).ctx, procedureNameOrPath: "work" }));
    const committed = git(box, "log", "--name-only", "--format=", `${before[0]}..HEAD`);
    t.check({
      content: [...new Set(committed.filter((file) => !file.startsWith("_bookkeeping/procedure/")))].toSorted(),
      left: git(box, "status", "--porcelain", "--untracked-files=all"),
    }, {
      content: ["_bookkeeping/output/made.txt", "_content/begun-both.md", "_content/both.md"],
      left: [" M _content/theirs.md", "?? _content/begun.md"],
    });
  });
});

// The first step's commit makes the draft the run's. When the second step puts the
// draft's own text back, that is one more change of the run's, not the edit it met.
void test("A run commits a file it put back to its uncommitted text, and leaves a staged one staged", async (t) => {
  await withBox({ work: procedure("work", [
    step("change", { run: "echo changed > _content/draft.md" }),
    step("restore", { run: "echo draft > _content/draft.md" }),
  ]) }, async (box) => {
    for (const name of ["draft", "staged"]) await box.write(`_content/${name}.md`, "one\n");
    box.commitAll("notes");
    for (const name of ["draft", "staged"]) await box.write(`_content/${name}.md`, "draft\n");
    git(box, "add", "_content/staged.md");
    valueOf(await startProcedure({ ctx: contextFor(box).ctx, procedureNameOrPath: "work" }));
    t.check({ draft: git(box, "show", "HEAD:_content/draft.md"), left: git(box, "status", "--porcelain", "--untracked-files=all") }, {
      draft: ["draft"],
      left: ["M  _content/staged.md"],
    });
  });
});

// ## A run does not start inside someone's unfinished merge
//
// Git refuses a commit of named files during a merge. The run used to fail at its
// first commit and leave a card that said "running"; before that, its whole-box
// commit finished the merge, conflict markers and all. A resumed run is refused too.
void test("An unfinished merge refuses a run before it makes a run card", async (t) => {
  await withBox({
    work: procedure("work", [step("write", { run: "echo mine > _bookkeeping/output/made.txt" })]),
    broken: procedure("broken", [step("fail", { run: "true", validate: "exit 1", severity: "abort" })]),
  }, async (box) => {
    t.check((await startProcedure({ ctx: contextFor(box).ctx, procedureNameOrPath: "broken" })).ok, false);
    const failedCard = await box.read(`${await requireRunDir(box, "broken")}/run.procedure-run.card`);
    await box.write("_content/note.md", "one\n");
    box.commitAll("note");
    const [main = ""] = git(box, "rev-parse", "--abbrev-ref", "HEAD");
    git(box, "checkout", "-q", "-b", "other");
    await box.write("_content/note.md", "other\n");
    box.commitAll("other");
    git(box, "checkout", "-q", main);
    await box.write("_content/note.md", "main\n");
    box.commitAll("main");
    assert.throws(() => git(box, "merge", "other"));
    const before = git(box, "rev-parse", "HEAD");

    const refused = { ok: false as const, error: { cause: "merge" as const, message: str`A git merge is unfinished in this box${any(String)}` } };
    t.check(await startProcedure({ ctx: contextFor(box).ctx, procedureNameOrPath: "work" }), refused);
    t.check(await resumeProcedure({ ctx: contextFor(box).ctx }), refused);
    t.check({ run: await runDirOf(box, "work"), head: git(box, "rev-parse", "HEAD"), conflict: git(box, "status", "--porcelain") }, {
      run: null, head: before, conflict: ["UU _content/note.md"],
    });
    t.check(await box.read(`${await requireRunDir(box, "broken")}/run.procedure-run.card`), failedCard);
  });
});
