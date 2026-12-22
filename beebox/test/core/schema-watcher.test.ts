// # Schema hot reload
//
// A running server watches the box's `src/schemas` and drops its cached
// schemas when a file changes (`core/schema-watcher.ts`). An editor's write
// burst must cause one invalidation, after the last write, and a box with no
// local schemas must still start (plan:small-dependency-sweep).
//
// Most tests here use a fake `fs.watch` and a mocked clock. On a real watch,
// macOS delivers directory events through FSEvents. On a busy Mac
// (2026-11-12) it delivered events 0.2 s to over 30 s late, split one burst
// into batches farther apart than the quiet window, and delivered the
// scaffold's own writes from before the watch started. No fixed wait bounds
// that (issues/closed/bugs/2026-11-12-schema-watcher-chunked-write-test-times-out-under-load.md).
// Linux inotify has no such delay, so the test of real events runs there only.
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import * as fs from "node:fs";
import { join } from "node:path";
import { mock } from "node:test";
import * as schemas from "../../src/schemas.js";
import type * as SchemaWatcher from "../../src/core/schema-watcher.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

type WatchListener = (event: string, filename: string | null) => void;

/** Load the watcher with invalidation counted, and optionally a substitute `node:fs`. */
async function watcherCountingInvalidations(t: Test, fsModule?: object) {
  const invalidated: string[] = [];
  const module = await t.mockImport<typeof SchemaWatcher>("../../src/core/schema-watcher.ts", {
    "node:fs": fsModule ?? fs,
    "../../src/schemas.ts": { ...schemas, invalidateBoxSchemas: (root: string) => invalidated.push(root) },
  });
  return { ...module, invalidated };
}

/** `node:fs` whose `watch` records its call and hands its listener to the test instead of the OS. */
function fsWithFakeWatch() {
  const listeners: WatchListener[] = [];
  const watched: { dir: string; options: unknown }[] = [];
  // `on` chains, as an FSWatcher's does.
  const handle = { on: () => handle, close: () => handle };
  // Same call shape as the watcher's `fs.watch(dir, options, listener)`.
  const fakeWatch = (...[dir, options, listener]: [dir: string, options: unknown, listener: WatchListener]) => {
    watched.push({ dir, options });
    listeners.push(listener);
    return handle;
  };
  return { fsModule: { ...fs, watch: fakeWatch }, listeners, watched };
}

test("a write in three chunks invalidates once, after the last", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const { fsModule, listeners } = fsWithFakeWatch();
  const { ensureSchemaWatcher, closeSchemaWatcher, invalidated } = await watcherCountingInvalidations(t, fsModule);
  await ensureSchemaWatcher(box.root);
  t.teardown(() => closeSchemaWatcher(box.root));
  // A missing listener leaves `invalidated` empty, so the checks below catch it.
  const [onEvent] = listeners;

  mock.timers.enable({ apis: ["setTimeout"] });
  t.teardown(() => mock.timers.reset());
  // Three chunks 50 ms apart: each lands inside the 150 ms quiet window of the one before.
  for (let chunk = 0; chunk < 3; chunk++) {
    onEvent?.("change", "note.ts");
    mock.timers.tick(50);
  }
  // 149 ms after the last chunk, 249 ms after the first: a timer that the
  // later chunks did not re-arm, or a shorter window, has fired by now.
  mock.timers.tick(99);
  t.check(invalidated, []);
  // 150 ms after the last chunk: its quiet window has passed.
  mock.timers.tick(1);
  t.check(invalidated, [box.root]);
  // Nothing re-fires once the burst has been handled.
  mock.timers.tick(1000);
  t.check(invalidated, [box.root]);
});

test("the watch is on the box's src/schemas directory alone and does not hold the process open", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const { fsModule, watched } = fsWithFakeWatch();
  const { ensureSchemaWatcher, closeSchemaWatcher } = await watcherCountingInvalidations(t, fsModule);
  await ensureSchemaWatcher(box.root);
  t.teardown(() => closeSchemaWatcher(box.root));
  // Not recursive: on Linux a recursive watch loses a file once it is replaced
  // (the next test). This check guards that on macOS, where that test is skipped.
  // Not persistent: see the comment at the `fs.watch` call.
  t.check(watched, [{ dir: join(box.root, "src/schemas"), options: { persistent: false } }]);
});

// A running server on Linux kept an early version of a schema that an agent
// edited several times (2026-12-21). An agent's edit tool writes a new file and
// renames it over the old one. The recursive watch reported the first such
// replacement and nothing after it.
test("every replacement of a schema file by rename invalidates", { skip: process.platform === "linux" ? false : "real watch events are prompt only on Linux; see the top comment" }, async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const file = join(box.root, "src/schemas/note.ts");
  fs.mkdirSync(join(box.root, "src/schemas"), { recursive: true });
  fs.writeFileSync(file, "// version 0\n");
  const { ensureSchemaWatcher, closeSchemaWatcher, invalidated } = await watcherCountingInvalidations(t);
  await ensureSchemaWatcher(box.root);
  t.teardown(() => closeSchemaWatcher(box.root));

  // The new content is written outside the watched directory, so the only
  // event is the rename onto the schema's name.
  const staged = join(box.root, "note.ts.staged");
  for (const version of [1, 2, 3]) {
    fs.writeFileSync(staged, `// version ${version}\n`);
    fs.renameSync(staged, file);
    await eventually(() => invalidated.length === version, { label: `invalidation ${version}` });
  }
  // An edit in place after the replacements is seen too.
  fs.writeFileSync(file, "// version 4\n");
  await eventually(() => invalidated.length === 4, { label: "invalidation 4" });
});

test("a box without src/schemas starts with no watcher and no error", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  fs.rmSync(join(box.root, "src/schemas"), { recursive: true, force: true });
  t.check(fs.existsSync(join(box.root, "src/schemas")), false);
  const { ensureSchemaWatcher, closeSchemaWatcher } = await watcherCountingInvalidations(t);
  await t.check(ensureSchemaWatcher(box.root), undefined);
  await t.check(closeSchemaWatcher(box.root), undefined);
});
