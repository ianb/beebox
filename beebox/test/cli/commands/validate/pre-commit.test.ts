// # `bbx validate --pre-commit`: the whole commit-time suite in one process
//
// `runPreCommitChecks` is what the per-box pre-commit hook invokes. It replaced
// three separate `bbx` calls, each of which paid the full CLI startup floor for a
// fraction of a second of work — see `plan:commit-performance`.
//
// Blocking findings (staged card/markdown validation, the unlisted-binary guard)
// go to stdout and set the exit code; the box-wide link scan is warn-only on
// stderr and never does.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execSync } from "node:child_process";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { runPreCommitChecks } from "../../../../src/cli/commands/validate/pre-commit.js";

const stage = (box: TmpBox) => { execSync("git add -A", { cwd: box.root }); };

// ## A staged card that fails validation blocks
void test("A staged card that fails validation blocks", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_content/notes/Plan.doc.card", "---\nstatus: not-a-doc-field\n---\nBody text\n");
  stage(box);

  const outcome = await runPreCommitChecks(box.root);
  t.check([outcome.errorCount > 0, outcome.report.includes("Plan.doc.card")], [
    true,
    true,
  ]);

  // A clean staged commit passes, and says nothing at all — the hook runs on every
  // single commit, so "No staged cards or markdown to validate" would be noise on
  // every one of them:

  await box.write("_content/notes/Plan.doc.card", "---\ntitle: Plan\n---\nBody text\n");
  stage(box);

  const clean = await runPreCommitChecks(box.root);
  t.check([clean.errorCount, clean.report, clean.linkWarnings], [
    0,
    "",
    null,
  ]);

  // Schemas stranded in the legacy `_config/schemas/` location block here too — the
  // same gate every other validate scope applies (`checkLegacySchemaPath` in
  // `validate.ts`), since the hook is the surface most likely to catch a misplaced
  // schema before anything else loads the box:

  await box.write("_config/schemas/doc.ts", "export {};\n");
  const legacy = await runPreCommitChecks(box.root);
  t.check([legacy.errorCount, legacy.report.includes("legacy location")], [
    1,
    true,
  ]);
});

// ## The box-wide link scan runs only on a staged delete or rename
//
// Only a delete or rename can make a link in an *unstaged referrer* newly dangle;
// an added or modified file can break only its own links, which the staged pass
// already checks. So a dangling link that already exists in the box is not
// re-warned on every unrelated commit.
//
// Here `notes.md` links to `target.md`, and both are committed and clean:
void test("Only a delete or rename can make a link in an unstaged referrer newly dangle;...", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_content/docs/target.md", "# Target\n");
  await box.write("_content/docs/notes.md", "See [target](/_content/docs/target.md).\n");
  stage(box);
  box.commitAll("seed");

  await box.write("_content/notes/Plan.doc.card", "---\ntitle: Plan\n---\nAn unrelated add.\n");
  stage(box);
  const added = await runPreCommitChecks(box.root);
  t.check([added.errorCount, added.linkWarnings], [
    0,
    null,
  ]);

  // Deleting the link target stages a `D`, so the scan runs and reports the now-dangling
  // link in `notes.md` — which is not staged, and which `--staged` could therefore
  // never see. It is a warning: the commit is not blocked.

  box.commitAll("unrelated");
  execSync("git rm -q _content/docs/target.md", { cwd: box.root });

  const deleted = await runPreCommitChecks(box.root);
  t.check(
    [
      deleted.errorCount,
      deleted.linkWarnings !== null && deleted.linkWarnings.includes("_content/docs/notes.md"),
      deleted.linkWarnings !== null && deleted.linkWarnings.includes("not blocking the commit"),
    ],
    [
    0,
    true,
    true,
  ],
  );
});

// ## The closed-vocabulary root check (Track C) blocks the commit
//
// `checkBoxRoot` is wired into `--pre-commit` as a blocking error — the check
// that would have caught the test1 stray-config incident at commit time, not
// just as a `bbx status` warning:
void test("checkBoxRoot is wired into --pre-commit as a blocking error — the check that...", async (t) => {
  t.teardown(async () => {
    try {
      await strayBox.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const strayBox = await makeTmpBox({ git: true });
  await strayBox.write("recipes/Bread.recipe.card", "---\ntitle: Bread\ncreated: 2026-08-19T10:00:00Z\n---\n");
  stage(strayBox);

  const strayOutcome = await runPreCommitChecks(strayBox.root);
  t.check([strayOutcome.errorCount > 0, strayOutcome.report.includes("Box root: recipes"), strayOutcome.report.includes("closed vocabulary")], [
    true,
    true,
    true,
  ]);
});

// ## A staged oversized binary in an attach scope blocks
//
// The unlisted-binary guard reads the index (`core/annex/staged-unlisted.ts`), so
// it fires at exactly the commit that would put the bytes into history:
void test("The unlisted-binary guard reads the index (core/annex/staged-unlisted.ts), so...", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  // A NUL byte makes it binary; large text passes the guard and stays in git.
  await box.write("_content/notes/Trip.attach/export.parquet", "\0" + "x".repeat(1024 * 1024 + 1));

  const unstaged = await runPreCommitChecks(box.root);
  t.check(unstaged.errorCount, 0);

  stage(box);
  const staged = await runPreCommitChecks(box.root);
  t.check([staged.errorCount, staged.report.includes("export.parquet")], [
    1,
    true,
  ]);
});

// ## A staged view that renders card text by hand blocks
//
// The edit hook makes this check, but a view written from a shell skips the
// hook. Only staged views count: an older one already in the box does not block
// an unrelated commit.
void test("a staged view that reads body outside Markdown blocks its own commit only", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await box.write("src/views/raw.tsx", "export default function Raw({ cards }) { return cards.map((c) => <p>{c.body}</p>); }\n");
  stage(box);
  const blocked = await runPreCommitChecks(box.root);
  t.check({ errorCount: blocked.errorCount, report: blocked.report }, {
    errorCount: 1,
    report: `View src/views/raw.tsx: View renders Markdown by hand:
  line 1: reads \`c.body\` outside \`<Markdown>\`
Render card text with \`Markdown\` from \`beebox/view-widgets\`. If it lacks something this view needs, say so in \`_config/feedback/\`.`,
  });

  execSync("git commit --no-verify -qm views", { cwd: box.root });
  await box.write("_content/notes/a.doc.card", "---\ntitle: A\n---\n");
  stage(box);
  const unrelated = await runPreCommitChecks(box.root);
  t.check({ errorCount: unrelated.errorCount, report: unrelated.report }, { errorCount: 0, report: "" });
});
