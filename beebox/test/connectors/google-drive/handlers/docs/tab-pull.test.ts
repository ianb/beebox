// # Google Docs — pull of a doc with tabs
//
// A doc with more than one tab syncs as one Markdown file per tab under
// `<basename>.attach/tabs/`, listed in the card's `tabs:` (plan:gdoc-tabs,
// Track 3). Exports run only when the doc changed, never land over an
// unpushed edit, and a failed export leaves the previous state and says why.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execSync } from "node:child_process";
import { access } from "node:fs/promises";
import { join } from "node:path";
import { parseFrontmatterObject } from "../../../../../src/cards/frontmatter.js";
import type { FakeDocument, FakeTab } from "../../../../../src/services/google-drive/core.js";
import { docBox, makeDoc } from "../gdoc-box.js";

console.warn = () => {};

function partyDoc(tabs?: FakeTab[]): FakeDocument {
  return {
    ...makeDoc({ id: "doc-p", title: "Party", markdown: "everything run together\n" }),
    tabs: tabs ?? [
      { id: "t.0", title: "Menu", markdown: "Soup.\n" },
      { id: "t.1", title: "Guests", markdown: "Priya.\n", footnotes: { "fn.1": {} } },
      { id: "t.2", title: "Seating", parentId: "t.1", markdown: "Juni.\n" },
    ],
  };
}

async function card(box: { read(path: string): Promise<string> }): Promise<Record<string, unknown> | null> {
  return parseFrontmatterObject(await box.read("_content/drive/Party.gdoc.card"));
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (_e) {
    return false;
  }
}

void test("First pull writes one file per tab and lists the tabs on the card", async (t) => {
  const { box, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Soup.\n");
  t.check(await box.read("_content/drive/Party.attach/tabs/Guests/Seating.md"), "Juni.\n");
  t.check(await exists(join(box.root, "_content/drive/Party.attach/Party.md")), false);
  const fields = await card(box);
  t.check(fields?.["content"], undefined);
  t.check(fields?.["tabs"], [
    { id: "t.0", title: "Menu", ref: "attach/tabs/Menu.md" },
    { id: "t.1", title: "Guests", ref: "attach/tabs/Guests.md", lossy: [{ type: "footnotes", count: 1 }] },
    { id: "t.2", title: "Seating", ref: "attach/tabs/Guests/Seating.md", parent: "t.1" },
  ]);
  t.check(fields?.["lossy"], [{ type: "footnotes", count: 1 }]);
});

// The per-tab export is rate limited, so a sync of an unchanged doc exports nothing.
void test("A sync with no change on Drive exports no tab", async (t) => {
  const { drive, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await connector.sync();
  const exported: string[] = [];
  const real = drive.exportDocTab.bind(drive);
  drive.exportDocTab = async (fileId, tabId) => {
    exported.push(tabId);
    return real(fileId, tabId);
  };
  await connector.sync();
  t.check(exported, []);
});

void test("A rate-limited export writes nothing, says why, and the next sync recovers", async (t) => {
  const document = partyDoc();
  document.tabExportStatus = new Map([["t.1", 429]]);
  const { box, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document });
  await connector.sync();
  // First add: no files yet, but the card exists and says why.
  t.check(await exists(join(box.root, "_content/drive/Party.attach/tabs/Menu.md")), false);
  t.check((await card(box))?.["sync_problem"],
    "Could not read every tab of this Google Doc (Exporting Google Docs tab t.1 returned HTTP 429 (text/html) " +
      "instead of Markdown); retrying on the next sync.");

  document.tabExportStatus.clear();
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Guests.md"), "Priya.\n");
  t.check((await card(box))?.["sync_problem"], undefined);
});

void test("An unpushed edit in one tab survives a remote change to another", async (t) => {
  const { box, drive, document, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await connector.sync();
  await box.write("_content/drive/Party.attach/tabs/Menu.md", "Soup and bread.\n");
  box.commitAll("edit menu");
  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  document.structure.revisionId = "rev-2";
  document.tabs![1]!.markdown = "Priya and Juni.\n";
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Soup and bread.\n");
  t.check(await box.read("_content/drive/Party.attach/tabs/Guests.md"), "Priya and Juni.\n");
});

// A file at a tab's path that the connector never wrote (its bookkeeping was
// lost, or someone put it there) is kept; the export is parked beside it.
void test("A file of unknown origin at a tab path is not overwritten", async (t) => {
  const { box, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await box.seed("_content/drive/Party.attach/tabs/Menu.md", "Someone else's menu.\n");
  box.commitAll("stray file");
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Someone else's menu.\n");
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.remote.md"), "Soup.\n");
  t.check((await card(box))?.["conflict"], true);
});

void test("A doc back to one tab returns to a single file, and its tab files go", async (t) => {
  const { box, drive, document, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await connector.sync();
  delete document.tabs;
  document.exports.set("text/markdown", "Just the menu.\n");
  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/Party.md"), "Just the menu.\n");
  t.check(await exists(join(box.root, "_content/drive/Party.attach/tabs/Menu.md")), false);
  t.check((await card(box))?.["content"], { ref: "attach/Party.md" });
});

// Two clean tabs swapping titles both move; neither cleanup deletes the
// other's new file.
void test("Two tabs that swap titles keep both files", async (t) => {
  const { box, document, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await connector.sync();
  document.tabs![0]!.title = "Guests";
  document.tabs![1]!.title = "Menu";
  document.structure.revisionId = "rev-2";
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Guests.md"), "Soup.\n");
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Priya.\n");
});

// The exports are paced, so a pull can run for seconds; an edit an agent
// makes meanwhile must survive it.
void test("An edit made while the tabs are being exported is not overwritten", async (t) => {
  const { box, document, drive, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await connector.sync();
  document.structure.revisionId = "rev-2";
  document.tabs![0]!.markdown = "Remote soup.\n";
  const real = drive.exportDocTab.bind(drive);
  drive.exportDocTab = async (fileId, tabId) => {
    await box.write("_content/drive/Party.attach/tabs/Menu.md", "Local soup.\n");
    return real(fileId, tabId);
  };
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Local soup.\n");
});

// The sync commits exactly the paths a pull reports, so a layout change must
// report what it deleted, or the deletion is left uncommitted.
void test("Converting an old single-file card to tabs commits the deletion of the old file", async (t) => {
  const document = partyDoc();
  const tabs = document.tabs ?? [];
  delete document.tabs;
  const { box, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document });
  await connector.sync();
  document.tabs = tabs;
  document.structure.revisionId = "rev-2";
  await connector.sync();
  t.check(await exists(join(box.root, "_content/drive/Party.attach/Party.md")), false);
  t.check(execSync("git status --porcelain -- _content", { cwd: box.root, encoding: "utf8" }), "");
});

// A read-only share has no Docs revision; Drive's modifiedTime is then the
// signal that the doc changed.
void test("A read-only tabbed doc, with no revision, still refreshes when it changes", async (t) => {
  const document = partyDoc();
  delete document.structure.revisionId;
  const { box, drive, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document });
  await connector.sync();
  document.tabs![1]!.markdown = "Priya and Juni.\n";
  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Guests.md"), "Priya and Juni.\n");
});

// On a case-insensitive filesystem (macOS) a case-only rename writes the same
// file it would otherwise clean up; the file must survive.
void test("A tab renamed only in case keeps its file", async (t) => {
  const { box, document, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await connector.sync();
  document.tabs![0]!.title = "menu";
  document.structure.revisionId = "rev-2";
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/menu.md"), "Soup.\n");
  t.check((await card(box))?.["tabs"], [
    { id: "t.0", title: "menu", ref: "attach/tabs/menu.md" },
    { id: "t.1", title: "Guests", ref: "attach/tabs/Guests.md", lossy: [{ type: "footnotes", count: 1 }] },
    { id: "t.2", title: "Seating", ref: "attach/tabs/Guests/Seating.md", parent: "t.1" },
  ]);
});
