// # Drive sync and Google's Sheets quota
//
// A sync reads a spreadsheet only when something changed, and leaves the rest
// for the next sync when Google refuses more requests.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { makeTmpBox } from "../helpers/test-helpers.js";
import { initBox } from "../../src/core/box/structure/core.js";
import { createFakeGoogleDrive, SheetsQuotaError, type FakeSpreadsheet } from "../../src/services/google-drive/core.js";
import { createGoogleDriveConnector } from "../../src/connectors/google-drive/connector.js";
import { loadDriveState, commitDriveStateDelta } from "../../src/connectors/google-drive/state.js";
import { invariant } from "../../src/shared/invariant.js";
import { isRecord } from "../../src/shared/is-record.js";
import { createGsheetTemplate } from "../../src/schemas/gsheet.js";
import { createGfolderTemplate } from "../../src/schemas/gfolder.js";

const SHEET = "application/vnd.google-apps.spreadsheet";
const MODIFIED = "2026-03-29T10:00:00Z";

/** A fake Drive of two-tab spreadsheets that counts Sheets requests and refuses them past `allowed`. */
function quotaDrive(ids: string[], parent?: string) {
  const inner = createFakeGoogleDrive({
    files: ids.map((id) => ({
      id, name: id, mimeType: SHEET, modifiedTime: MODIFIED, trashed: false,
      owners: [{ emailAddress: "test@example.com" }],
      ...(parent === undefined ? {} : { parents: [parent] }),
    })),
    spreadsheets: new Map(ids.map((id): [string, FakeSpreadsheet] => [id, {
      metadata: {
        spreadsheetId: id,
        properties: { title: id },
        sheets: [{ properties: { sheetId: 0, title: "One" } }, { properties: { sheetId: 1, title: "Two" } }],
      },
      sheets: new Map([["One", [["a"]]], ["Two", [["b"]]]]),
    }])),
  });
  const quota = { requests: 0, allowed: Number.POSITIVE_INFINITY };
  const spend = () => {
    if (quota.requests >= quota.allowed) throw new SheetsQuotaError();
    quota.requests += 1;
  };
  const drive = {
    ...inner,
    getSpreadsheet: async (id: string) => { spend(); return inner.getSpreadsheet(id); },
    getSheetValues: async (id: string, opts: { sheetTitle: string }) => { spend(); return inner.getSheetValues(id, opts); },
    updateSheetValues: async (id: string, opts: { sheetTitle: string; values: string[][] }) => {
      spend();
      return inner.updateSheetValues(id, opts);
    },
  };
  return { drive, inner, quota };
}

async function sheetBox(ids: string[]) {
  const box = await makeTmpBox({ git: true });
  await initBox(box.root);
  for (const id of ids) {
    await box.seed(`_content/drive/${id}.gsheet.card`, createGsheetTemplate({
      driveId: id, title: id, modified: MODIFIED, link: `https://example.com/${id}`, owner: "test@example.com", sheets: [],
    }));
  }
  box.commitAll("add sheets");
  const remote = quotaDrive(ids);
  const connector = createGoogleDriveConnector(box.root, remote.drive);
  /** One sync, with the Sheets requests it made. */
  const sync = async (allowed?: number) => {
    remote.quota.requests = 0;
    remote.quota.allowed = allowed ?? Number.POSITIVE_INFINITY;
    const { success, created, updated, pushed, deferred, error } = await connector.sync();
    return { requests: remote.quota.requests, success, changed: [...created, ...updated].length, pushed, deferred, error };
  };
  return { box, sync, ...remote };
}

/** Rewrite one file's stored `extra` as if time had passed. */
async function patchExtra(root: string, opts: { id: string; extra: Record<string, unknown> }) {
  const state = await loadDriveState(root);
  const snapshot = structuredClone(state);
  Object.assign(state.files[opts.id]?.extra ?? {}, opts.extra);
  await commitDriveStateDelta({ boxRoot: root, snapshot, working: state });
}

const quiet = { requests: 0, success: true, changed: 0, pushed: undefined, deferred: undefined, error: undefined };

void test("An unchanged spreadsheet costs no Sheets request; an edited one is read", async (t) => {
  const { box, sync, inner } = await sheetBox(["alpha", "beta"]);
  t.teardown(() => box.cleanup());
  t.check((await sync()).requests, 10);
  t.check(await sync(), quiet);

  const alpha = inner.files.find((f) => f.id === "alpha");
  if (alpha) alpha.modifiedTime = "2026-03-30T10:00:00Z";
  inner.spreadsheets.get("alpha")?.sheets.set("One", [["changed"]]);
  t.check(await sync(), { ...quiet, requests: 5, changed: 2 });
  t.check(await readFile(join(box.root, "_content/drive/alpha.attach/One.json"), "utf-8"), `[
["changed"]
]
`);
});

// `TODAY()` changes a value without moving Drive's modified time.
void test("An unchanged spreadsheet is read again once its last read is old", async (t) => {
  const { box, sync } = await sheetBox(["alpha"]);
  t.teardown(() => box.cleanup());
  await sync();
  const lastRead = (await loadDriveState(box.root)).files["alpha"]?.extra["lastRead"];
  invariant(isRecord(lastRead), "the first sync recorded its read");
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  await patchExtra(box.root, { id: "alpha", extra: { lastRead: { ...lastRead, at: hoursAgo(5) } } });
  t.check((await sync()).requests, 0);
  await patchExtra(box.root, { id: "alpha", extra: { lastRead: { ...lastRead, at: hoursAgo(13) } } });
  t.check((await sync()).requests, 5);
});

// The second spreadsheet is refused after its first tab. Nothing of it is
// written, the first one is committed, and the next sync reads only the second.
void test("A refused spreadsheet is left for the next sync, and the finished one is kept", async (t) => {
  const { box, sync } = await sheetBox(["alpha", "beta"]);
  t.teardown(() => box.cleanup());
  const first = await sync(8);
  t.check({ success: first.success, deferred: first.deferred, error: first.error }, {
    success: true, deferred: ["_content/drive/beta.gsheet.card"], error: undefined,
  });
  t.check(await readFile(join(box.root, "_content/drive/beta.attach/One.json"), "utf-8").catch(() => "absent"), "absent");
  const second = await sync();
  t.check({ requests: second.requests, deferred: second.deferred }, { requests: 5, deferred: undefined });
  t.check((await loadDriveState(box.root)).files["beta"]?.extra["deferredSince"], undefined);
});

void test("A spreadsheet refused for more than 6 hours is an error", async (t) => {
  const { box, sync } = await sheetBox(["alpha"]);
  t.teardown(() => box.cleanup());
  await sync(0);
  await patchExtra(box.root, { id: "alpha", extra: { deferredSince: "2026-01-01T00:00:00.000Z" } });
  const late = await sync(0);
  t.check({ success: late.success, error: late.error }, {
    success: false,
    error: "_content/drive/alpha.gsheet.card has waited since 2026-01-01T00:00:00.000Z: Google keeps refusing requests because of its rate limit (429)",
  });
});

// Each pushed tab costs two requests. The first reached Google, so it is
// reported; the second is pushed by the next sync, which then reads the result.
void test("A push stopped between tabs reports the tab it wrote", async (t) => {
  const { box, sync, inner } = await sheetBox(["alpha"]);
  t.teardown(() => box.cleanup());
  await sync();
  for (const tab of ["One", "Two"]) {
    await writeFile(join(box.root, `_content/drive/alpha.attach/${tab}.json`), JSON.stringify([["edited"]]));
  }
  const stopped = await sync(2);
  t.check({ pushed: stopped.pushed, deferred: stopped.deferred }, {
    pushed: ["_content/drive/alpha.attach/One.json"], deferred: ["_content/drive/alpha.gsheet.card"],
  });
  const next = await sync();
  t.check({ requests: next.requests, pushed: next.pushed }, { requests: 7, pushed: ["_content/drive/alpha.attach/Two.json"] });
  t.check(inner.updateLog.map(({ sheetTitle }) => sheetTitle), ["One", "Two"]);
});

void test("A comments file deleted in the box comes back without a Sheets request", async (t) => {
  const { box, sync, drive } = await sheetBox(["alpha"]);
  t.teardown(() => box.cleanup());
  drive.listComments = async () => [{ id: "c1", content: "Check this" }];
  const connector = createGoogleDriveConnector(box.root, drive);
  await connector.sync();
  await rm(join(box.root, "_content/drive/alpha.attach/alpha.comments.json"));
  t.check((await connector.sync()).updated, ["_content/drive/alpha.attach/alpha.comments.json"]);
  t.check((await sync()).requests, 0);
});

// A new folder child has no card until it is read, so every sync finds it
// again. Its wait must not start over each time.
void test("A new folder child keeps its place while Google refuses it", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await initBox(box.root);
  await box.seed("_content/drive/folder/Folder.gfolder.card", createGfolderTemplate({ driveId: "folder-1" }));
  box.commitAll("mount folder");
  const { drive, inner, quota } = quotaDrive(["child"], "folder-1");
  inner.files.push({ id: "folder-1", name: "Folder", mimeType: "application/vnd.google-apps.folder", modifiedTime: MODIFIED, trashed: false });
  const connector = createGoogleDriveConnector(box.root, drive);
  quota.allowed = 0;
  t.check((await connector.sync()).deferred, ["_content/drive/folder/child.gsheet.card"]);
  await patchExtra(box.root, { id: "child", extra: { deferredSince: "2026-01-01T00:00:00.000Z" } });
  t.check((await connector.sync()).success, false);
  quota.allowed = Number.POSITIVE_INFINITY;
  const caught = await connector.sync();
  t.check({ success: caught.success, created: caught.created.toSorted() }, {
    success: true,
    created: [
      "_content/drive/folder/child.attach/One.json",
      "_content/drive/folder/child.attach/Two.json",
      "_content/drive/folder/child.gsheet.card",
    ],
  });
});
