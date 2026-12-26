// # The commit after an unattended job takes only the job's files
//
// `ensureAgentCommitted` counted every modified file as the job's, so an edit a
// person had not finished went into "Reactor: agent work (fallback commit)"
// (`issues/…/2026-12-25-reactor-fallback-commit-takes-other-peoples-edits.md`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { execFileSync } from "node:child_process";
import { captureBaseline, ensureAgentCommitted } from "../../../../src/core/agent/invoke/commit.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { createFakeAgent } from "../../fake-agent.js";

const git = (box: TmpBox, ...args: string[]) => execFileSync("git", args, { cwd: box.root, encoding: "utf-8" }).trim().split("\n").filter((line) => line !== "");

/** A box with three committed notes, where a person has edited `theirs.md` and begun `draft.md`. */
async function boxWithUnfinishedEdits(): Promise<TmpBox> {
  const box = await makeTmpBox({ git: true });
  for (const name of ["theirs", "shared", "job"]) await box.write(`_content/${name}.md`, "one\n");
  box.commitAll("notes");
  await box.write("_content/theirs.md", "one\nhalf a tho");
  await box.write("_content/shared.md", "one\ntheirs\n");
  await box.write("_content/draft.md", "begun\n");
  return box;
}

const ensure = async (box: TmpBox, work: () => Promise<void>) => {
  const agent = createFakeAgent({ name: "job", act: async () => ({ success: true, output: "" }) });
  const baseline = await captureBaseline(box.root);
  await work();
  await ensureAgentCommitted({ boxRoot: box.root, agent, baseline, fallbackMessage: "fallback", fallbackTrailers: {} });
  return agent.invocations.map((invocation) => invocation.prompt);
};

void test("the fallback commit leaves an edit that was there before the job", async (t) => {
  const box = await boxWithUnfinishedEdits();
  t.teardown(() => box.cleanup());
  await ensure(box, async () => {
    await box.write("_content/job.md", "one\ntwo\n");
    await box.write("_content/new.md", "new\n");
    // A file both changed goes in whole: its parts cannot be told apart here.
    await box.write("_content/shared.md", "one\ntheirs\njob\n");
  });
  t.check(git(box, "show", "--name-only", "--format=%s"), ["fallback", "_content/job.md", "_content/new.md", "_content/shared.md"]);
  t.check(git(box, "status", "--porcelain"), [any(String).includes("_content/theirs.md"), "?? _content/draft.md"]);
});

void test("a job that changed nothing is not asked to commit someone else's edit", async (t) => {
  const box = await boxWithUnfinishedEdits();
  t.teardown(() => box.cleanup());
  const before = git(box, "rev-parse", "HEAD");
  t.check(await ensure(box, async () => {}), []);
  t.check(git(box, "rev-parse", "HEAD"), before);
});

// `git add` fails on the old name of a staged rename: it is in neither the
// index nor the working tree. The commit must still take both halves.
void test("the fallback commit takes a rename the job had staged", async (t) => {
  const box = await boxWithUnfinishedEdits();
  t.teardown(() => box.cleanup());
  await ensure(box, async () => { git(box, "mv", "_content/job.md", "_content/moved.md"); });
  t.check(git(box, "show", "--name-only", "--no-renames", "--format=%s"), ["fallback", "_content/job.md", "_content/moved.md"]);
});
