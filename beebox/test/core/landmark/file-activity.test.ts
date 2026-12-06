// # File activity per landmark (the place menu's "Recent files" order)
//
// `readContentActivity` reads when each `_content/` file last changed —
// committed (git log) or uncommitted (git status + mtime) — and
// `fileActivityByLandmark` gives each change to the deepest listed landmark
// that holds it. See `src/core/landmark/file-activity.ts` and
// `plan:landmark-menu-sort`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFileSync } from "node:child_process";
import { utimes } from "node:fs/promises";
import {
  fileActivityByLandmark,
  parseCommitLog,
  parseStatusPaths,
  readContentActivity,
} from "../../../src/core/landmark/file-activity.js";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";

const DAY_S = 24 * 60 * 60;
const BASE_S = 1_790_000_000;

/** Commit everything with a fixed committer date, `day` days after BASE_S. */
function commitAt(box: TmpBox, day: number): void {
  const date = `@${BASE_S + day * DAY_S} +0000`;
  execFileSync("git", ["add", "-A"], { cwd: box.root, stdio: "pipe" });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", `day ${day}`], {
    cwd: box.root,
    stdio: "pipe",
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

const ms = (day: number) => (BASE_S + day * DAY_S) * 1000;

// ## Parsing git's NUL-delimited output
//
// Git puts a newline before the first path of each commit, and with `-z` it
// does not quote non-ASCII names. Traversal order is not time order, so the
// newest time per path wins, not the first one seen.
void test("commit log parsing keeps the newest time per path", (t) => {
  const output = "\u0001200\0\n_content/a/x.md\0_content/é/y.md\0\u0001300\0\n_content/a/x.md\0";
  t.check(parseCommitLog(output), new Map([
    ["_content/a/x.md", 300_000],
    ["_content/é/y.md", 200_000],
  ]));
  t.end();
});

void test("status parsing takes the path after the two status letters", (t) => {
  t.check(parseStatusPaths(" M _content/a/x.md\0?? _content/b/new file.md\0"), ["_content/a/x.md", "_content/b/new file.md"]);
  t.end();
});

// ## Attribution: deepest landmark wins, root takes the rest
void test("each change goes to the deepest listed landmark", (t) => {
  const latest = new Map([
    ["_content/loose.md", 1],
    ["_content/a/one.md", 2],
    ["_content/a/b/two.md", 5],
    ["_content/a/b/c/three.md", 4],
    ["_content/elsewhere/four.md", 3],
  ]);
  // The root dir is `""`; `_content/a/b/c` is not a landmark, so its file is b's.
  t.check(fileActivityByLandmark(latest, ["", "_content/a", "_content/a/b"]), {
    "": 3,
    "_content/a": 2,
    "_content/a/b": 5,
  });
  // With no root landmark listed, files outside every landmark belong to none.
  t.check(fileActivityByLandmark(latest, ["_content/a"]), { "_content/a": 5 });
  t.end();
});

// ## Against a real repository
//
// Landmark cards and generated docs do not count: the daily intention refresh
// commits to landmark cards, and generated docs are rewritten by the engine.
// An uncommitted save counts, dated by its mtime: view saves do not commit.
void test("reads committed and uncommitted changes from a real repository", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());

  await box.write("_content/garden/Garden.landmark.card", "---\nnavigation:\n  label: Garden\n---\n");
  await box.write("_content/garden/plan.md", "beds\n");
  await box.write("_content/kitchen/Kitchen.landmark.card", "---\nnavigation:\n  label: Kitchen\n---\n");
  await box.write("_content/kitchen/menu.md", "soup\n");
  await box.write("_content/docs/generated/guide.md", "generated\n");
  await box.write("_config/box.json", "{}\n");
  commitAt(box, 1);

  await box.write("_content/garden/plan.md", "beds and paths\n");
  commitAt(box, 2);

  // Day 3: only a landmark card and generated docs change.
  await box.write("_content/kitchen/Kitchen.landmark.card", "---\nnavigation:\n  label: Kitchen!\n---\n");
  await box.write("_content/docs/generated/guide.md", "regenerated\n");
  commitAt(box, 3);

  const dirs = ["_content/garden", "_content/kitchen"];
  t.check(fileActivityByLandmark(await readContentActivity(box.root), dirs), {
    "_content/garden": ms(2),
    "_content/kitchen": ms(1),
  });

  // An uncommitted save moves the kitchen ahead; a second read at the same
  // HEAD still sees it (only the committed half is cached).
  await box.write("_content/kitchen/menu.md", "stew\n");
  const saved = new Date(ms(4));
  await utimes(box.path("_content/kitchen/menu.md"), saved, saved);
  t.check(fileActivityByLandmark(await readContentActivity(box.root), dirs), {
    "_content/garden": ms(2),
    "_content/kitchen": ms(4),
  });

  // A new commit moves HEAD, and the cache reads again.
  commitAt(box, 5);
  t.check(fileActivityByLandmark(await readContentActivity(box.root), dirs), {
    "_content/garden": ms(2),
    "_content/kitchen": ms(5),
  });
});

// ## History rewritten under the cache
//
// A new HEAD that descends from the cached one reads only the new commits.
// One that does not (a reset, a rebase) reads the history again, so a change
// that no longer exists stops counting.
void test("a rewritten history is read again, not merged into the cache", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("_content/garden/Garden.landmark.card", "---\nnavigation:\n  label: Garden\n---\n");
  await box.write("_content/kitchen/Kitchen.landmark.card", "---\nnavigation:\n  label: Kitchen\n---\n");
  await box.write("_content/garden/plan.md", "beds\n");
  await box.write("_content/kitchen/menu.md", "soup\n");
  commitAt(box, 1);
  const dirs = ["_content/garden", "_content/kitchen"];
  await readContentActivity(box.root);

  await box.write("_content/garden/plan.md", "paths\n");
  commitAt(box, 2);
  t.check(fileActivityByLandmark(await readContentActivity(box.root), dirs), {
    "_content/garden": ms(2),
    "_content/kitchen": ms(1),
  });

  // Drop day 2 and commit a kitchen change instead.
  execFileSync("git", ["reset", "-q", "--hard", "HEAD~1"], { cwd: box.root, stdio: "pipe" });
  await box.write("_content/kitchen/menu.md", "stew\n");
  commitAt(box, 3);
  t.check(fileActivityByLandmark(await readContentActivity(box.root), dirs), {
    "_content/garden": ms(1),
    "_content/kitchen": ms(3),
  });
});

// ## A box with no commits fails loudly
//
// The client shows a notice and keeps recent-chat order; a failure is not
// cached, so the next read after the first commit succeeds.
void test("a repository with no commits rejects, then recovers", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("_content/a/x.md", "x\n");

  await t.check(readContentActivity(box.root).then(() => "resolved", () => "rejected"), "rejected");

  commitAt(box, 1);
  t.check(fileActivityByLandmark(await readContentActivity(box.root), [""]), { "": ms(1) });
});
