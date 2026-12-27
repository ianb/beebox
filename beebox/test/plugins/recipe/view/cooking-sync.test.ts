// # Recipe progress on two devices
//
// `CookingSync` (`src/plugins/recipe/view/cooking-sync.ts`) shows a tap at once,
// writes it behind, and when another device wrote first applies it again on
// top. The file host here checks versions as `PUT /api/files/*` does.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { parseCooking } from "../../../../src/plugins/recipe/cooking.js";
import { CookingSync, type CookingFiles, type CookingSnapshot, type FileVersion } from "../../../../src/plugins/recipe/view/cooking-sync.js";

const CARD = "_content/recipes/Pie.recipe.card";
const START = Date.parse("2026-03-04T18:00:00Z");

class ConflictError extends Error {
  readonly current: FileVersion | null;
  constructor(current: FileVersion | null) {
    super("conflict");
    // eslint-disable-next-line unicorn/custom-error-definition -- stands in for the host's error, which views recognize by this name
    this.name = "ViewFileConflictError";
    this.current = current;
  }
}

/** One file, versioned by a counter. `offline` refuses every write. */
function fileHost() {
  const host: { text: string | null; version: number; offline: boolean } = { text: null, version: 0, offline: false };
  const current = (): FileVersion | null =>
    host.text === null ? null : { path: "", size: host.text.length, mtimeMs: host.version, etag: String(host.version) };
  const files: CookingFiles = {
    readFile: async () => {
      if (host.text === null) throw new Error("404");
      return host.text;
    },
    writeFile: async (_path, { content, expect }) => {
      if (host.offline) throw new Error("offline");
      const now = current();
      const matches = expect === "absent" ? now === null : now !== null && expect?.etag === now.etag;
      if (!matches) throw new ConflictError(now);
      host.text = content;
      host.version += 1;
      return { path: "", size: content.length, mtimeMs: host.version, etag: String(host.version) };
    },
  };
  return { host, files, current };
}

function device(files: CookingFiles, now?: () => number) {
  let shown: CookingSnapshot = { cooking: null, unsaved: false };
  const sync = new CookingSync({ cardPath: CARD, files, now: now ?? (() => START), onChange: (next) => { shown = next; } });
  return { sync, done: () => shown.cooking?.done ?? [], shown: () => shown };
}

const mark = (key: string) => ({ kind: "mark", keys: [key], done: true, rows: [] }) as const;

// ## Taps on two devices are both kept
void test("Two devices that both think there is no file keep both marks", async (t) => {
  const { files, current } = fileHost();
  const [phone, tablet] = [device(files), device(files)];
  await Promise.all([phone.sync.refresh(undefined), tablet.sync.refresh(undefined)]);
  await Promise.all([phone.sync.change(mark("cream")), tablet.sync.change(mark("sift"))]);
  t.check(tablet.done(), ["cream", "sift"]);
  // The phone hears of the new version from its file listing.
  await phone.sync.refresh(current() ?? undefined);
  t.check(phone.done(), ["cream", "sift"]);
});

// ## A tap shows before it is saved
void test("A tap shows at once, and quick taps are all saved", async (t) => {
  const { host, files } = fileHost();
  const phone = device(files);
  const saves = [phone.sync.change(mark("a")), phone.sync.change(mark("b")), phone.sync.change(mark("c"))];
  t.check(phone.done(), ["a", "b", "c"]);
  await Promise.all(saves);
  t.check(parseCooking(host.text ?? "", START)?.done, ["a", "b", "c"]);
});

// ## A failed save stays on screen, says so, and is saved by the next tap
void test("Marks made offline are kept, flagged, and written once saving works", async (t) => {
  const { host, files } = fileHost();
  const phone = device(files);
  host.offline = true;
  await phone.sync.change(mark("a"));
  t.check(phone.shown().unsaved, true);
  t.check(phone.done(), ["a"]);
  host.offline = false;
  await phone.sync.change(mark("b"));
  t.check(phone.shown().unsaved, false);
  t.check(parseCooking(host.text ?? "", START)?.done, ["a", "b"]);
});

// ## Progress leaves an open card after a day
void test("A card left open forgets progress a day old", async (t) => {
  const { files } = fileHost();
  let now = START;
  const tablet = device(files, () => now);
  await tablet.sync.change(mark("a"));
  now = START + 25 * 60 * 60 * 1000;
  tablet.sync.expire();
  t.check(tablet.done(), []);
});

// ## A mark that never saved is a day old too
void test("A mark made offline yesterday does not join today's cooking", async (t) => {
  const { host, files } = fileHost();
  let now = START;
  const tablet = device(files, () => now);
  host.offline = true;
  await tablet.sync.change(mark("a"));
  now = START + 25 * 60 * 60 * 1000;
  host.offline = false;
  await tablet.sync.change(mark("b"));
  t.check(parseCooking(host.text ?? "", now)?.done, ["b"]);
});
