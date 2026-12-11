// # readSourceRecords: a view's read of a source's records
//
// A view passes a source card and its own `readFile`
// (`src/shared/source-records.ts`). It gets the records on the site at the
// last read, each with the person's marks, and how fresh they are.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readSourceRecords } from "../../src/shared/source-records.js";

const CARD = { path: "_config/sources/Garden.source.card" };
const line = (value: unknown) => `${JSON.stringify(value)}\n`;

/** A `readFile` over an in-memory file map; a missing path rejects, as the view's reader does. */
class FetchFailedError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = "FetchFailedError";
  }
}

function reader(files: Record<string, string | number>): (path: string) => Promise<string> {
  return (path) => {
    const file = files[path];
    if (typeof file === "string") return Promise.resolve(file);
    return Promise.reject(new FetchFailedError(file ?? 404));
  };
}

void test("records come with marks; a record that left the site is omitted", async (t) => {
  const read = await readSourceRecords(CARD, reader({
    "_config/sources/Garden.attach/data/records.jsonl":
      line({ id: "p1", data: { title: "Saving tomato seed" }, at: "2026-03-03T09:30:00.000Z", firstSeen: "2026-03-03T10:00:00.000Z", lastSeen: "2026-03-05T10:00:00.000Z" }) +
      line({ id: "p2", data: { title: "Frost dates" }, firstSeen: "2026-03-01T10:00:00.000Z", lastSeen: "2026-03-05T10:00:00.000Z" }) +
      line({ id: "p0", data: { title: "Old post" }, firstSeen: "2026-02-01T10:00:00.000Z", lastSeen: "2026-02-02T10:00:00.000Z", gone: { at: "2026-02-03T10:00:00.000Z", kind: "gone" } }) +
      "not json\n",
    "_config/sources/Garden.attach/data/state.json": JSON.stringify({ nextSeq: 4, baselined: true, lastOk: "2026-03-05T10:00:00.000Z", latest: { kind: "ok" }, targets: {} }),
    "_config/sources/Garden.attach/marks.jsonl":
      line({ id: "p1", mark: "seen", at: "2026-03-04T08:00:00.000Z" }) +
      line({ id: "p2", mark: "dismissed", at: "2026-03-04T08:00:00.000Z" }) +
      line({ id: "p2", mark: "dismissed", at: "2026-03-04T09:00:00.000Z", clear: true }) +
      line({ id: "p2", mark: "starred", at: "2026-03-04T09:00:00.000Z" }),
  }));
  t.check(read, {
    asOf: "2026-03-05T10:00:00.000Z",
    latest: "ok",
    failing: null,
    targets: {},
    records: [
      { id: "p1", data: { title: "Saving tomato seed" }, at: "2026-03-03T09:30:00.000Z", firstSeen: "2026-03-03T10:00:00.000Z", lastSeen: "2026-03-05T10:00:00.000Z", marks: ["seen"] },
      { id: "p2", data: { title: "Frost dates" }, firstSeen: "2026-03-01T10:00:00.000Z", lastSeen: "2026-03-05T10:00:00.000Z", marks: ["starred"] },
    ],
  });
});

void test("a failing source keeps its records and says since when; a source that never ran is empty", async (t) => {
  const failing = await readSourceRecords(CARD, reader({
    "_config/sources/Garden.attach/data/records.jsonl": line({ id: "p1", data: 1, firstSeen: "a", lastSeen: "b" }),
    "_config/sources/Garden.attach/data/state.json": JSON.stringify({
      lastOk: "2026-03-03T10:00:00.000Z",
      latest: { kind: "auth-required", reason: "logged-out", fixableBy: "person" },
      episode: { failure: { kind: "auth-required", reason: "logged-out", fixableBy: "person" }, since: "2026-03-04T10:00:00.000Z" },
    }),
  }));
  t.check(failing, {
    asOf: "2026-03-03T10:00:00.000Z",
    latest: "auth-required",
    failing: { kind: "auth-required", since: "2026-03-04T10:00:00.000Z" },
    targets: {},
    records: [{ id: "p1", data: 1, firstSeen: "a", lastSeen: "b", marks: [] }],
  });
  t.check(await readSourceRecords(CARD, reader({})), { records: [], asOf: null, latest: null, failing: null, targets: {} });
});

void test("a read that fails is an error, not an empty fresh source; a failing target shows beside a fresh source", async (t) => {
  const state = JSON.stringify({
    lastOk: "2026-03-05T10:00:00.000Z",
    latest: { kind: "ok" },
    targets: {
      acme: { lastOk: "2026-03-05T10:00:00.000Z" },
      globex: { lastOk: "2026-03-01T10:00:00.000Z", episode: { failure: { kind: "unreachable", detail: "HTTP 500" }, since: "2026-03-02T10:00:00.000Z" } },
      retired: { lastOk: "2026-02-01T10:00:00.000Z", unreportedSince: "2026-02-02T10:00:00.000Z" },
    },
  });
  // The records file answers HTTP 500 while the state file reads: the view must not show "no records, read today".
  await t.check(
    readSourceRecords(CARD, reader({ "_config/sources/Garden.attach/data/records.jsonl": 500, "_config/sources/Garden.attach/data/state.json": state })).catch((e: unknown) => (e instanceof Error ? e.message : String(e))),
    "HTTP 500",
  );
  const records = line({ id: "a1", data: 1, target: "acme", firstSeen: "a", lastSeen: "b" }) + line({ id: "r1", data: 1, target: "retired", firstSeen: "a", lastSeen: "b" });
  const read = await readSourceRecords(CARD, reader({ "_config/sources/Garden.attach/data/state.json": state, "_config/sources/Garden.attach/data/records.jsonl": records }));
  // A record of a target the recipe no longer reads is history, not a current record.
  t.check(read.records.map((record) => record.id), ["a1"]);
  t.check(read.targets, {
    acme: { asOf: "2026-03-05T10:00:00.000Z", failing: null },
    globex: { asOf: "2026-03-01T10:00:00.000Z", failing: { kind: "unreachable", since: "2026-03-02T10:00:00.000Z" } },
  });
});
