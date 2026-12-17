// # Deleting what a store no longer refers to
//
// `cleanStore` (`src/core/sources/store/cleanup.ts`) deletes a saved file once
// no record names it, and an archive once it is older than the change log.
// See plan:source-runs-and-readers (Track G).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { cleanStore } from "../../../../src/core/sources/store/cleanup.js";
import type { StoredRecord } from "../../../../src/core/sources/state.js";

const NOW = "2026-03-31T08:00:00.000Z";
const DAY_MS = 86_400_000;
const record = (id: string, hash: string): StoredRecord => ({ id, data: {}, firstSeen: NOW, lastSeen: NOW, files: [{ name: "photo.jpg", hash }] });

void test("a file lives as long as a record that names it, in the store or in an archive", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-store-"));
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }));
  const save = async (name: string, daysOld: number) => {
    const file = path.join(dir, "files", name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "x");
    const when = new Date(Date.parse(NOW) - daysOld * DAY_MS);
    await fs.utimes(file, when, when);
  };
  await save("kept.jpg", 90);
  await save("archived.jpg", 90);
  await save("old-archive.jpg", 90);
  await save("unnamed.jpg", 90);
  // Saved by a run that failed before it stored the record.
  await save("just-saved.jpg", 2);
  for (const [archive, hash] of [["archive-2026-03-20", "archived"], ["archive-2025-11-01-2", "old-archive"]] as const) {
    await fs.mkdir(path.join(dir, archive));
    await fs.writeFile(path.join(dir, archive, "records.jsonl"), `${JSON.stringify(record("a", hash))}\n`);
  }
  await cleanStore(dir, { records: [record("r", "kept")], now: NOW, archiveMs: 90 * DAY_MS });
  t.check((await fs.readdir(path.join(dir, "files"))).toSorted(), ["archived.jpg", "just-saved.jpg", "kept.jpg"]);
  t.check((await fs.readdir(dir)).toSorted(), ["archive-2026-03-20", "files"]);
  // An archive that cannot be read may name a file: none is deleted, and the run that called this goes on.
  await save("unnamed.jpg", 90);
  await fs.writeFile(path.join(dir, "archive-2026-03-20", "records.jsonl"), "{ torn");
  const { warn } = console;
  console.warn = () => { /* it names the archive */ };
  t.teardown(() => { console.warn = warn; });
  await cleanStore(dir, { records: [record("r", "kept")], now: NOW, archiveMs: 90 * DAY_MS });
  t.check((await fs.readdir(path.join(dir, "files"))).toSorted(), ["archived.jpg", "just-saved.jpg", "kept.jpg", "unnamed.jpg"]);
  // A store with no files and no archives is left alone.
  await cleanStore(path.join(dir, "none"), { records: [], now: NOW, archiveMs: DAY_MS });
});
