// # Box file watcher: one recursive watch per root
//
// macOS watches a whole root with one recursive `fs.watch`, so no directory
// ceiling applies, and what arrives with a moved tree is found by a walk. The
// watch per directory that Linux uses is in `file-watcher.test.ts`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureBoxWatcher, closeBoxWatcher } from "../../../src/core/box/file-watcher.js";
import { watchLimitStatus } from "../../../src/core/box/watch-limit.js";
import { createEventBus, type BusEvent } from "../../../src/core/event-bus/core.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { fakeWatch } from "./fake-watch.js";

/** The path of a `file-change` event, or undefined for any other event. */
function fileChangePath(event: BusEvent): string | undefined {
  return event.event === "file-change" ? event.data.path : undefined;
}

// ## A recursive watch covers a box of any size with one handle
//
// macOS takes one recursive watch per root. A box with 5,564 `.attach`
// directories passed the per-directory ceiling and got no live updates in most
// of its content (issues/closed/bugs/2026-09-07-box-watcher-ceiling-leaves-attach-scopes-unwatched.md).
// The ceiling here is 1, so a watcher that still opened a watch per directory
// would miss the deep file. The recursive watch cannot skip the high-churn
// trees, so their events arrive and must be dropped.
void test("A recursive watch reports a file at any depth and drops the excluded trees.", async (t) => {
  t.teardown(async () => {
    try {
      await closeBoxWatcher(box.root);
      bus.close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox();
  const bus = createEventBus(box.root, { pollInterval: 60_000 });
  const seen: string[] = [];
  bus.subscribe({ listener: (e) => { const changed = fileChangePath(e); if (changed !== undefined) seen.push(changed); } });

  const fake = fakeWatch();
  const watcher = ensureBoxWatcher(box.root, { eventBus: bus, maxWatchedDirs: 1, watchTree: fake.watchDir });
  await watcher.ready;

  for (const filename of [
    "_content/trips/Beach.attach/Photo.attach/photo.png",
    "_bookkeeping/procedure/runs/r1/log.txt",
    "_bookkeeping/trash/old.md",
    ".git/index",
  ]) fake.fire({ dir: box.root, event: "change", filename });

  t.check({ seen, watched: watcher.watchedDirs(), limit: watchLimitStatus(box.root) }, {
    seen: ["_content/trips/Beach.attach/Photo.attach/photo.png"],
    watched: ["."],
    limit: null,
  });
});

// ## Under a recursive watch, a tree moved in is announced too
//
// Moving a populated directory is one FSEvents notification, for its top
// (measured on macOS 27.2, 2026-12-26), so the files inside it are announced by
// a walk, as they are with one watch per directory. A second notification for
// the same directory does not announce them again.
void test("Under a recursive watch, a populated directory moved in announces its files once.", async (t) => {
  t.teardown(async () => {
    try {
      await closeBoxWatcher(box.root);
      bus.close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox();
  const bus = createEventBus(box.root, { pollInterval: 60_000 });
  const seen: string[] = [];
  bus.subscribe({ listener: (e) => { const changed = fileChangePath(e); if (changed !== undefined) seen.push(changed); } });
  await box.write("store/Trip.attach/pages/one.md", "hi\n");

  const fake = fakeWatch();
  // No window: a repeat within one would be held back, and hide a second walk.
  const watcher = ensureBoxWatcher(box.root, { eventBus: bus, coalesceMs: 0, watchTree: fake.watchDir });
  await watcher.ready;
  fake.fire({ dir: box.root, event: "rename", filename: "store/Trip.attach" });
  await watcher.settled();
  t.check(seen, ["store/Trip.attach", "store/Trip.attach/pages", "store/Trip.attach/pages/one.md"]);

  await eventually(() => {
    fake.fire({ dir: box.root, event: "rename", filename: "store/Trip.attach" });
    return seen.length > 3;
  }, { label: "the second notification", timeoutMs: 60_000 });
  await watcher.settled();
  t.check(seen.filter((changed) => changed.endsWith("one.md")), ["store/Trip.attach/pages/one.md"]);
});

// ## A tree that left the box and came back is announced again
//
// Its directories keep their inodes, and what changed in them outside the box
// gave no event. So when a tree goes, every directory in it is forgotten.
void test("Under a recursive watch, a file added to a tree while it was outside the box is announced on its return.", async (t) => {
  const box = await makeTmpBox();
  const outside = await makeTmpBox();
  const bus = createEventBus(box.root, { pollInterval: 60_000 });
  t.teardown(async () => {
    await closeBoxWatcher(box.root);
    bus.close();
    await box.cleanup();
    await outside.cleanup();
  });
  const seen: string[] = [];
  bus.subscribe({ listener: (e) => { const changed = fileChangePath(e); if (changed !== undefined) seen.push(changed); } });
  await box.write("store/Trip.attach/pages/one.md", "hi\n");

  const fake = fakeWatch();
  const watcher = ensureBoxWatcher(box.root, { eventBus: bus, watchTree: fake.watchDir });
  await watcher.ready;
  const moved = async () => {
    fake.fire({ dir: box.root, event: "rename", filename: "store/Trip.attach" });
    await watcher.settled();
  };
  await moved();
  const inside = join(box.root, "store/Trip.attach");
  const away = join(outside.root, "Trip.attach");
  await rename(inside, away);
  await moved();
  await writeFile(join(away, "pages", "two.md"), "hi\n");
  await rename(away, inside);
  await moved();
  t.check(seen.filter((changed) => changed.endsWith("two.md")), ["store/Trip.attach/pages/two.md"]);
});
