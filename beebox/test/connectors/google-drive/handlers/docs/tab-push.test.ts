// # Google Docs — push of an edited tab
//
// An edited tab file is written into its own tab through the Docs API: the
// Markdown goes through a scratch import, the copy goes out in one batch
// conditioned on the revision the files were exported from, and every other
// tab is untouched (plan:gdoc-tabs, Track 5). The fake's scratch import keeps
// each Markdown line as a paragraph, so a push round-trips exactly.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { parseFrontmatterObject } from "../../../../../src/cards/frontmatter.js";
import type { DocumentStructure, FakeDocument } from "../../../../../src/services/google-drive/core.js";
import { docBox, makeDoc } from "../gdoc-box.js";

console.warn = () => {};

function partyDoc(): FakeDocument {
  return {
    ...makeDoc({ id: "doc-p", title: "Party", markdown: "unused\n" }),
    tabs: [
      { id: "t.0", title: "Menu", markdown: "Soup.\n" },
      { id: "t.1", title: "Guests", markdown: "Priya.\n" },
    ],
  };
}

async function syncedParty() {
  const setup = await docBox({ id: "doc-p", name: "Party", stem: "Party", document: partyDoc() });
  await setup.connector.sync();
  return setup;
}

async function editMenu(box: { write(path: string, content: string): Promise<void>; commitAll(message: string): void }, content: string): Promise<void> {
  await box.write("_content/drive/Party.attach/tabs/Menu.md", content);
  box.commitAll("edit menu");
}

async function syncProblem(box: { read(path: string): Promise<string> }): Promise<unknown> {
  return parseFrontmatterObject(await box.read("_content/drive/Party.gdoc.card"))?.["sync_problem"];
}

void test("An edited tab is written into its tab only, and the scratch doc is deleted", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "# Menu\n\nSoup and bread.\n");
  await connector.sync();

  t.check(drive.batchUpdateLog, [{ fileId: "doc-p", requiredRevisionId: "rev-1", tabIds: ["t.0"] }]);
  t.check(document.tabs?.map((tab) => tab.markdown), ["# Menu\n\nSoup and bread.\n", "Priya.\n"]);
  t.check(drive.contentUpdateLog, []);
  t.check(drive.files.map((f) => f.id), ["doc-p"]);
  t.check(drive.deletedFiles, ["scratch-2-0"]);
  // The pull after the push re-exports the tab; the file is what was pushed.
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "# Menu\n\nSoup and bread.\n");
  t.check(await syncProblem(box), undefined);

  // A second edit pushes cleanly: the baseline moved to the pushed revision.
  // Drive's modifiedTime catches up with a Docs API write a moment later
  // (measured 2026-11-27); that must not read as a remote edit.
  drive.files[0]!.modifiedTime = "2099-01-01T00:00:00Z";
  await editMenu(box, "# Menu\n\nSoup, bread, salad.\n");
  await connector.sync();
  t.check(drive.batchUpdateLog.map((entry) => entry.requiredRevisionId), ["rev-1", "rev-batch-1"]);
});

void test("A remote change since the last pull parks the edited tab's upstream copy", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "Soup and bread.\n");
  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  document.structure.revisionId = "rev-2";
  document.tabs![0]!.markdown = "Ham.\n";
  await connector.sync();

  t.check(drive.batchUpdateLog, []);
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.remote.md"), "Ham.\n");
  t.check(parseFrontmatterObject(await box.read("_content/drive/Party.gdoc.card"))?.["conflict"], true);
});

// The batch is conditioned on the revision the files came from, not on one
// read later: an edit made upstream while the scratch doc is being imported
// rejects the whole batch.
void test("An upstream edit during the scratch import rejects the batch; the next sync parks", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "Soup and bread.\n");
  const realImport = drive.importMarkdownAsDocument.bind(drive);
  drive.importMarkdownAsDocument = async (opts) => {
    document.structure.revisionId = "rev-collaborator";
    drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
    document.tabs![0]!.markdown = "Ham.\n";
    drive.importMarkdownAsDocument = realImport;
    return realImport(opts);
  };
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(document.tabs![0]!.markdown, "Ham.\n");
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Soup and bread.\n");

  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.remote.md"), "Ham.\n");
});

void test("Content the Docs API cannot write into a tab refuses the push, and the scratch doc is still deleted", async (t) => {
  const { box, drive, connector } = await syncedParty();
  await editMenu(box, "Soup.\n\n---\n");
  const realGet = drive.getDocument.bind(drive);
  drive.getDocument = async (fileId): Promise<DocumentStructure> => {
    if (!fileId.startsWith("scratch-")) return realGet(fileId);
    const scratch = await realGet(fileId);
    return {
      ...scratch,
      tabs: [{ tabProperties: { tabId: "t.0", title: "Tab 1" }, documentTab: { body: { content: [
        { paragraph: { elements: [{ textRun: { content: "Soup.\n" } }] } },
        { paragraph: { elements: [{ horizontalRule: {} }, { textRun: { content: "\n" } }] } },
      ] } } }],
    };
  };
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(drive.deletedFiles, ["scratch-2-0"]);
  t.check(await syncProblem(box),
    "Tab \"Menu\" contains horizontal rule, which the Google Docs API cannot write into a tab. " +
      "Remove it from tabs/Menu.md, or make the change in Google Docs.");
});

void test("A scratch doc is deleted even when reading it back fails", async (t) => {
  const { box, drive, connector } = await syncedParty();
  await editMenu(box, "Soup and bread.\n");
  const realGet = drive.getDocument.bind(drive);
  drive.getDocument = async (fileId) => {
    if (fileId.startsWith("scratch-")) throw new Error("socket hang up");
    return realGet(fileId);
  };
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(drive.files.map((f) => f.id), ["doc-p"]);
  t.check(await syncProblem(box), "Could not push the edited tabs (tab \"Menu\": socket hang up); retrying on the next sync.");
});

void test("Stripped trailing whitespace in a nested list on the second tab parks that tab", async (t) => {
  const document = partyDoc();
  document.tabs![1]!.markdown = "- [ ] Parent  \n      - [ ] Child  \n";
  const { box, drive, connector } = await docBox({ id: "doc-p", name: "Party", stem: "Party", document });
  await connector.sync();
  await box.write("_content/drive/Party.attach/tabs/Guests.md", "- [ ] Parent\n      - [ ] Child\n");
  box.commitAll("lint damage");
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(await box.read("_content/drive/Party.attach/tabs/Guests.remote.md"), "- [ ] Parent  \n      - [ ] Child  \n");
});

void test("An edit to a tab deleted in Google Docs is refused by name", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "Soup and bread.\n");
  document.tabs = document.tabs!.filter((tab) => tab.id !== "t.0");
  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(await syncProblem(box),
    "Tab \"Menu\" was deleted in Google Docs, so the edit in tabs/Menu.md cannot be pushed. " +
      "Move what you need into another tab file, then delete tabs/Menu.md.");
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Soup and bread.\n");
});

// A refusal keeps the edit pending, and the baseline with it: a remote change
// made while it waits is still a divergence when the cause is fixed.
void test("A checked box refuses the push; a remote change meanwhile parks once it is removed", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "- [x] Soup\n");
  await connector.sync();
  t.check(await syncProblem(box),
    "Tab \"Menu\" has a checked checkbox, which the Google Docs API cannot write into a tab; " +
      "pushing it would uncheck it. Change it in Google Docs.");

  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  document.structure.revisionId = "rev-2";
  document.tabs![1]!.markdown = "Priya and Juni.\n";
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Guests.md"), "Priya and Juni.\n");

  await editMenu(box, "- [ ] Soup\n");
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.remote.md"), "Soup.\n");

  // Merging and deleting the parked copy lets the edit through.
  await unlink(join(box.root, "_content/drive/Party.attach/tabs/Menu.remote.md"));
  box.commitAll("merged");
  await connector.sync();
  t.check(drive.batchUpdateLog.map((entry) => entry.tabIds), [["t.0"]]);
});

// Throwing away an edit that was parked must not leave the file at the old
// text with a baseline that says it is current: the next pull re-exports it.
void test("A conflicted edit that is reverted instead of merged gets the remote text back", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "Local soup.\n");
  document.structure.revisionId = "rev-2";
  document.tabs![0]!.markdown = "Remote soup.\n";
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.remote.md"), "Remote soup.\n");

  await editMenu(box, "Soup.\n");
  await unlink(join(box.root, "_content/drive/Party.attach/tabs/Menu.remote.md"));
  box.commitAll("discard the edit");
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Remote soup.\n");
  t.check(drive.batchUpdateLog, []);
});

// A doc that drops to one tab while two tab files hold edits: the kept tab
// files are still pending, so the baseline must not move past them.
void test("Dropping to one tab with edits pending keeps them pending against the old revision", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "Local soup.\n");
  await box.write("_content/drive/Party.attach/tabs/Guests.md", "Local guests.\n");
  box.commitAll("edit both");
  document.tabs = [{ id: "t.0", title: "Menu", markdown: "Remote soup.\n" }];
  document.exports.set("text/markdown", "Remote soup.\n");
  document.structure.revisionId = "rev-2";
  await connector.sync();
  // Guests is gone upstream: refused. Delete it as told; the Menu edit was made
  // against rev-1, so it parks rather than overwriting rev-2.
  await unlink(join(box.root, "_content/drive/Party.attach/tabs/Guests.md"));
  box.commitAll("drop guests");
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.remote.md"), "Remote soup.\n");
});

// A reverted tab whose refresh failed is still behind the baseline; an edit
// made to it before a refresh succeeds parks instead of overwriting.
void test("Editing a tab again before its missed refresh lands parks it", async (t) => {
  const { box, drive, document, connector } = await syncedParty();
  await editMenu(box, "Local soup.\n");
  document.structure.revisionId = "rev-2";
  document.tabs![0]!.markdown = "Remote soup.\n";
  await connector.sync();
  await editMenu(box, "Soup.\n");
  await unlink(join(box.root, "_content/drive/Party.attach/tabs/Menu.remote.md"));
  box.commitAll("discard the edit");
  document.tabExportStatus = new Map([["t.0", 429]]);
  await connector.sync();
  document.tabExportStatus.clear();
  await editMenu(box, "Soup and salad.\n");
  await connector.sync();
  t.check(drive.batchUpdateLog, []);
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.remote.md"), "Remote soup.\n");
});

// Parking is all or nothing: one failed export leaves no `.remote.md` behind
// that would hold back the retry of every tab.
void test("A conflict whose second export fails parks nothing and says why", async (t) => {
  const { box, document, connector } = await syncedParty();
  await editMenu(box, "Local soup.\n");
  await box.write("_content/drive/Party.attach/tabs/Guests.md", "Local guests.\n");
  box.commitAll("edit both");
  document.structure.revisionId = "rev-2";
  document.tabExportStatus = new Map([["t.1", 429]]);
  await connector.sync();
  t.check(await syncProblem(box),
    "Could not push the edited tabs (tab \"Guests\": Exporting Google Docs tab t.1 returned HTTP 429 (text/html) " +
      "instead of Markdown); retrying on the next sync. Could not read every tab of this Google Doc " +
      "(Exporting Google Docs tab t.1 returned HTTP 429 (text/html) instead of Markdown); retrying on the next sync.");
  t.check(parseFrontmatterObject(await box.read("_content/drive/Party.gdoc.card"))?.["conflict"], undefined);
});
