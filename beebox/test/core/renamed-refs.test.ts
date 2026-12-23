// # A commit that moves files without `bbx mv` fixes the references to them
//
// The pre-commit hook asks git which files the staged commit renames, and
// rewrites the references that broke. It follows only a move git recorded;
// a target that is merely gone is left alone.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { makeTmpBox, type TmpBox } from "../helpers/test-helpers.js";
import { movedPaths, repairRenamedRefs } from "../../src/core/renamed-refs.js";

const git = (box: TmpBox, args: string[]) => execFileSync("git", args, { cwd: box.root, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] });
const card = (title: string, body: string) => `---\ntitle: ${title}\n---\n${body}\n`;

async function seeded(): Promise<TmpBox> {
  const box = await makeTmpBox({ git: true });
  await box.write("_content/notes/Bread.doc.card", card("Bread", "Flour, water, salt and a long slow rise overnight."));
  await box.write("_content/notes/Bread.doc.attach/loaf.md", "A loaf, sliced.\n");
  await box.write("_content/notes/Index.doc.card", card("Index", "See [bread](/_content/notes/Bread.doc.card)."));
  await box.write("_content/docs/list.md", "- [bread](/_content/notes/Bread.doc.card)\n- [loaf](/_content/notes/Bread.doc.attach/loaf.md)\n");
  box.commitAll("seed");
  return box;
}

function moveBread(box: TmpBox): void {
  mkdirSync(box.path("_content/food"), { recursive: true });
  git(box, ["mv", "_content/notes/Bread.doc.card", "_content/food/Bread.doc.card"]);
  git(box, ["mv", "_content/notes/Bread.doc.attach", "_content/food/Bread.doc.attach"]);
}

void test("References to moved files are rewritten and staged", async (t) => {
  const box = await seeded();
  t.teardown(() => box.cleanup());
  moveBread(box);

  t.check(await repairRenamedRefs(box.root), {
    refs: 3,
    staged: ["_content/notes/Index.doc.card", "_content/docs/list.md"],
    unstaged: [],
  });
  t.check(git(box, ["show", ":_content/docs/list.md"]), "- [bread](/_content/food/Bread.doc.card)\n- [loaf](/_content/food/Bread.doc.attach/loaf.md)\n");
  t.check(git(box, ["show", ":_content/notes/Index.doc.card"]), card("Index", "See [bread](/_content/food/Bread.doc.card)."));
  // Nothing is left to do, so a second run is silent.
  t.check(await repairRenamedRefs(box.root), null);
});

// ## Someone else's unfinished edit stays out of the commit
//
// The reference is still fixed on disk, but the file is not staged.
void test("A file with unstaged edits is fixed on disk and not staged", async (t) => {
  const box = await seeded();
  t.teardown(() => box.cleanup());
  moveBread(box);
  await box.write("_content/docs/list.md", "- [bread](/_content/notes/Bread.doc.card)\n- half a thought\n");

  t.check(await repairRenamedRefs(box.root), {
    refs: 2,
    staged: ["_content/notes/Index.doc.card"],
    unstaged: ["_content/docs/list.md"],
  });
  t.check(await box.read("_content/docs/list.md"), "- [bread](/_content/food/Bread.doc.card)\n- half a thought\n");
  t.check(git(box, ["diff", "--cached", "--name-only", "--", "_content/docs"]), "");
});

// ## Only tracked regular files are written
//
// A symlink can lead to a file outside the box, and git would not show the edit.
void test("A symlinked document is left alone", async (t) => {
  const box = await seeded();
  const other = await makeTmpBox();
  t.teardown(() => Promise.all([box.cleanup(), other.cleanup()]));
  const link = "[bread](/_content/notes/Bread.doc.card)\n";
  await other.write("_content/outside.md", link);
  symlinkSync(other.path("_content/outside.md"), box.path("_content/docs/linked.md"));
  box.commitAll("link");
  moveBread(box);
  await repairRenamedRefs(box.root);
  t.check(await other.read("_content/outside.md"), link);
});

// ## A file name that looks like a pattern stages only itself
void test("Brackets in a name do not stage a neighbor's draft", async (t) => {
  const box = await seeded();
  t.teardown(() => box.cleanup());
  await box.write("_content/docs/Notes[1].md", "[bread](/_content/notes/Bread.doc.card)\n");
  await box.write("_content/docs/Notes1.md", "Finished.\n");
  box.commitAll("notes");
  moveBread(box);
  await box.write("_content/docs/Notes1.md", "Half a thought\n");
  await repairRenamedRefs(box.root);
  t.check(git(box, ["diff", "--cached", "--name-only", "--", "_content/docs"]).trim().split("\n"), ["_content/docs/Notes[1].md", "_content/docs/list.md"]);
});

// ## A moved file's relative links were written from its old folder
void test("A moved file keeps pointing at what it pointed at", async (t) => {
  const box = await seeded();
  t.teardown(() => box.cleanup());
  await box.write("_content/a/guide.md", "A guide to the sidebar and its parts.\n\n[sidebar](local.md)\n");
  await box.write("_content/a/local.md", "The sidebar the guide means.\n");
  await box.write("_content/b/local.md", "Another page with the same name, unrelated to it.\n");
  box.commitAll("guides");
  mkdirSync(box.path("_content/c"));
  git(box, ["mv", "_content/b/local.md", "_content/c/local.md"]);
  git(box, ["mv", "_content/a/guide.md", "_content/b/guide.md"]);
  await repairRenamedRefs(box.root);
  t.check(await box.read("_content/b/guide.md"), "A guide to the sidebar and its parts.\n\n[sidebar](../a/local.md)\n");
});

// ## A deletion is not a move
void test("A deleted target is left for the link report", async (t) => {
  const box = await seeded();
  t.teardown(() => box.cleanup());
  git(box, ["rm", "-q", "_content/notes/Bread.doc.card"]);
  t.check(await repairRenamedRefs(box.root), null);
});

// ## Through real commits
//
// `git commit -a` and `git commit -- <paths>` each give the hook their own
// temporary index. The first can take the fix. For the second, a path the hook
// staged would enter the commit and be staged for reversal afterwards, so the
// fix stays on disk.
void test("The hook leaves a clean index after each kind of commit", async (t) => {
  const box = await seeded();
  t.teardown(() => box.cleanup());
  const bbx = new URL("../../bin/bbx", import.meta.url).pathname;
  writeFileSync(box.path(".git/hooks/pre-commit"), `#!/bin/sh\nexec "${bbx}" validate --pre-commit\n`, { mode: 0o755 });
  const refs = () => git(box, ["grep", "-h", "-o", "_content/[a-z]*/Bread.doc.card", "HEAD", "--", "_content/docs"]).trim();

  moveBread(box);
  git(box, ["commit", "-q", "-a", "-m", "move"]);
  t.check([refs(), git(box, ["status", "--porcelain"])], ["_content/food/Bread.doc.card", ""]);

  git(box, ["mv", "_content/food/Bread.doc.card", "_content/notes/Bread.doc.card"]);
  git(box, ["commit", "-q", "-m", "back", "--", "_content/food/Bread.doc.card", "_content/notes/Bread.doc.card"]);
  t.check([refs(), git(box, ["status", "--porcelain"]).split("\n").toSorted()], [
    "_content/food/Bread.doc.card",
    ["", " M _content/docs/list.md", " M _content/notes/Index.doc.card"],
  ]);
});

// ## Which renames count, and which directories moved
void test("movedPaths keeps sure moves and whole directories", async (t) => {
  t.check(Object.fromEntries(movedPaths([
    { from: "_content/a/One.doc.card", to: "_content/b/One.doc.card", similarity: 60 },
    { from: "_content/a/Two.doc.card", to: "_content/b/Three.doc.card", similarity: 95 },
    // Two short cards of one type look alike; git's guess is not proof.
    { from: "_content/a/Four.doc.card", to: "_content/b/Five.doc.card", similarity: 70 },
    // A trashed file is gone.
    { from: "_content/a/Six.doc.card", to: "_bookkeeping/trash/Six.doc.card", similarity: 100 },
    // This directory went two ways.
    { from: "_content/c/x/1.md", to: "_content/d/x/1.md", similarity: 100 },
    { from: "_content/c/x/2.md", to: "_content/e/x/2.md", similarity: 100 },
    // So did this one, though only one file kept its name.
    { from: "_content/f/1.md", to: "_content/g/1.md", similarity: 100 },
    { from: "_content/f/2.md", to: "_content/h/3.md", similarity: 100 },
  ])), {
    "_content/a/One.doc.card": "_content/b/One.doc.card",
    "_content/a": "_content/b",
    "_content/a/Two.doc.card": "_content/b/Three.doc.card",
    "_content/c/x/1.md": "_content/d/x/1.md",
    "_content/c/x/2.md": "_content/e/x/2.md",
    "_content/f/1.md": "_content/g/1.md",
    "_content/f/2.md": "_content/h/3.md",
  });
});
