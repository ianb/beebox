// # Google Docs — push of a single-layout card
//
// A single-layout card pushes `<basename>.md` over the whole doc through
// Drive's Markdown import, which leaves one tab. These tests hold the rules
// that keep that from deleting tabs or overwriting a remote edit
// (plan:gdoc-tabs, Track 2): the last read before the upload must show one tab
// at the baseline revision; a refusal is visible on the card; the baseline
// stays pinned while an edit or a parked copy is pending.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { access, unlink } from "node:fs/promises";
import { join } from "node:path";
import { parseFrontmatterObject } from "../../../../../src/cards/frontmatter.js";
import type { FakeDocument } from "../../../../../src/services/google-drive/core.js";
import { docBox, makeDoc } from "../gdoc-box.js";

console.warn = () => {};

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (_e) {
    return false;
  }
}

/** A doc with three tabs, as Drive's whole-doc export runs them together. */
function tabbedDoc(): FakeDocument {
  return {
    ...makeDoc({ id: "doc-t", title: "Party", markdown: "Menu body.\n\nGuests body.\n\nTasks body.\n" }),
    tabs: [
      { id: "t.0", title: "Menu", markdown: "Menu body.\n" },
      { id: "t.1", title: "Guests", markdown: "Guests body.\n" },
      { id: "t.2", title: "Tasks", parentId: "t.1", markdown: "Tasks body.\n" },
    ],
  };
}

async function cardField(
  box: { read(path: string): Promise<string> },
  at: { stem: string; field: string },
): Promise<unknown> {
  return parseFrontmatterObject(await box.read(`_content/drive/${at.stem}.gdoc.card`))?.[at.field];
}

// The incident: a doc with tabs that synced as one concatenated `.md` before
// tabs were handled. Its edit must not be uploaded — Drive's import would
// delete the Guests and Tasks tabs — and the card must say why. The pull in
// the same pass splits the doc into tab files and keeps the edited `.md`;
// from then on the card says where the edit belongs.
void test("An edit to a tabbed doc's old single .md is refused, and the tabs survive", async (t) => {
  const document = tabbedDoc();
  const tabs = document.tabs ?? [];
  delete document.tabs;
  const { box, drive, connector } = await docBox({ id: "doc-t", name: "Party", stem: "Party", document });
  await connector.sync();
  t.check(await box.read("_content/drive/Party.attach/Party.md"), "Menu body.\n\nGuests body.\n\nTasks body.\n");
  // The doc has tabs, which the connector did not know about when it synced.
  document.tabs = tabs;
  await box.write("_content/drive/Party.attach/Party.md", "Menu body, edited.\n");
  box.commitAll("edit");
  await connector.sync();

  t.check(drive.contentUpdateLog, []);
  t.check(document.tabs?.map((tab) => tab.title), ["Menu", "Guests", "Tasks"]);
  t.check(await cardField(box, { stem: "Party", field: "sync_problem" }),
    "This Google Doc now has 3 tabs; pushing Party.md would delete all but the first.");
  t.check(await box.read("_content/drive/Party.attach/Party.md"), "Menu body, edited.\n");
  t.check(await box.read("_content/drive/Party.attach/tabs/Menu.md"), "Menu body.\n");

  await connector.sync();
  t.check(drive.contentUpdateLog, []);
  t.check(await cardField(box, { stem: "Party", field: "sync_problem" }),
    "This Google Doc has tabs, synced as one file per tab under tabs/. Move the edit in Party.md " +
      "into the matching file under tabs/, then delete Party.md.");
});

// Today's revision check survives the reordering: a remote edit that changed
// the revision but not Drive's modifiedTime still parks instead of uploading.
void test("A revision change seen in the last read before upload parks upstream", async (t) => {
  const { box, drive, document, connector } = await docBox({ id: "doc-r", name: "Rev", stem: "Rev", doc: { markdown: "One.\n" } });
  await connector.sync();
  await box.write("_content/drive/Rev.attach/Rev.md", "One, edited.\n");
  box.commitAll("edit");
  document.structure.revisionId = "rev-2";
  document.exports.set("text/markdown", "One, remote.\n");
  await connector.sync();

  t.check(drive.contentUpdateLog, []);
  t.check(await box.read("_content/drive/Rev.attach/Rev.remote.md"), "One, remote.\n");
  t.check(await cardField(box, { stem: "Rev", field: "conflict" }), true);
});

// A merge is checked against the copy it was made from: if the remote moves
// on while the person merges, deleting `.remote.md` parks the newer copy
// instead of pushing over it.
void test("A remote edit made during a merge parks again after .remote.md is deleted", async (t) => {
  const { box, drive, document, connector } = await docBox({ id: "doc-m", name: "Merge", stem: "Merge", doc: { markdown: "R1.\n" } });
  await connector.sync();
  await box.write("_content/drive/Merge.attach/Merge.md", "Local.\n");
  box.commitAll("edit");
  const file = drive.files[0]!;
  file.modifiedTime = "2026-04-27T10:00:00Z";
  document.structure.revisionId = "rev-2";
  document.exports.set("text/markdown", "R2.\n");
  await connector.sync();
  t.check(await box.read("_content/drive/Merge.attach/Merge.remote.md"), "R2.\n");

  // Google moves to R3 while the person merges R2.
  file.modifiedTime = "2026-04-28T10:00:00Z";
  document.structure.revisionId = "rev-3";
  document.exports.set("text/markdown", "R3.\n");
  await connector.sync();
  await box.write("_content/drive/Merge.attach/Merge.md", "Local + R2.\n");
  await unlink(join(box.root, "_content/drive/Merge.attach/Merge.remote.md"));
  box.commitAll("merge R2");
  await connector.sync();

  t.check(drive.contentUpdateLog, []);
  t.check(await box.read("_content/drive/Merge.attach/Merge.remote.md"), "R3.\n");
});

// With the Docs API off, a remote change made while an edit waits must not be
// absorbed into the baseline: when the API returns, the push parks.
void test("Both sides edit during a Docs API outage; after recovery the push parks", async (t) => {
  const { box, drive, document, connector } = await docBox({ id: "doc-o", name: "Out", stem: "Out", doc: { markdown: "Base.\n" } });
  await connector.sync();
  const realGetDocument = drive.getDocument.bind(drive);
  drive.getDocument = async () => { throw new Error("socket hang up"); };
  await box.write("_content/drive/Out.attach/Out.md", "Local.\n");
  box.commitAll("edit");
  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  document.structure.revisionId = "rev-2";
  document.exports.set("text/markdown", "Remote.\n");
  // During the outage the push is refused: it cannot read the tab count, and
  // with a stored revision it judges divergence by revision, not modifiedTime.
  await connector.sync();
  t.check(drive.contentUpdateLog, []);
  t.check(await exists(join(box.root, "_content/drive/Out.attach/Out.remote.md")), false);

  // The pending edit kept the baseline at rev-1, so once the API answers the
  // remote's rev-2 is a divergence: parked, not overwritten.
  drive.getDocument = realGetDocument;
  await connector.sync();
  t.check(drive.contentUpdateLog, []);
  t.check(await box.read("_content/drive/Out.attach/Out.remote.md"), "Remote.\n");
});

// A second edit pushes cleanly instead of reading the first push as a remote
// change. Drive's modifiedTime settles a moment after a write (measured
// 2026-11-27), so the time the pull records can move afterwards with no edit;
// the Docs revision is what decides.
void test("Two edits in two syncs both push, with no false conflict", async (t) => {
  const { box, drive, connector } = await docBox({ id: "doc-2", name: "Twice", stem: "Twice", doc: { markdown: "Zero.\n" } });
  await connector.sync();
  for (const [i, body] of ["One.\n", "Two.\n"].entries()) {
    await box.write("_content/drive/Twice.attach/Twice.md", body);
    box.commitAll(`edit ${body}`);
    await connector.sync();
    drive.files[0]!.modifiedTime = `2099-01-0${String(i + 1)}T00:00:00Z`;
  }
  t.check(drive.contentUpdateLog.map((entry) => entry.content), ["One.\n", "Two.\n"]);
  t.check(await cardField(box, { stem: "Twice", field: "conflict" }), undefined);
});

// A `.remote.md` parked before this connector recorded parked revisions has no
// known revision; the baseline holds, so a remote edit made during the merge
// still parks.
void test("A conflict parked before parked revisions were recorded still guards the merge", async (t) => {
  const { box, drive, document, connector } = await docBox({ id: "doc-l", name: "Legacy", stem: "Legacy", doc: { markdown: "R1.\n" } });
  await connector.sync();
  await box.write("_content/drive/Legacy.attach/Legacy.md", "Local.\n");
  await box.write("_content/drive/Legacy.attach/Legacy.remote.md", "R1.\n");
  box.commitAll("old-style park");
  drive.files[0]!.modifiedTime = "2026-04-28T10:00:00Z";
  document.structure.revisionId = "rev-3";
  document.exports.set("text/markdown", "R3.\n");
  await connector.sync();
  await unlink(join(box.root, "_content/drive/Legacy.attach/Legacy.remote.md"));
  box.commitAll("merged");
  await connector.sync();
  t.check(drive.contentUpdateLog, []);
  t.check(await box.read("_content/drive/Legacy.attach/Legacy.remote.md"), "R3.\n");
});

// After a pull without the Docs API there is no revision to compare. A remote
// edit that Drive's lagging modifiedTime does not show yet is still caught by
// comparing the export with the one the file was pulled as.
void test("Without a stored revision, a changed export parks even when modifiedTime has not moved", async (t) => {
  const { box, drive, document, connector } = await docBox({ id: "doc-n", name: "NoRev", stem: "NoRev", doc: { markdown: "Base.\n" } });
  const realGetDocument = drive.getDocument.bind(drive);
  drive.getDocument = async () => { throw new Error("socket hang up"); };
  await connector.sync();
  drive.getDocument = realGetDocument;
  await box.write("_content/drive/NoRev.attach/NoRev.md", "Local.\n");
  box.commitAll("edit");
  document.exports.set("text/markdown", "Remote.\n");
  document.structure.revisionId = "rev-2";
  await connector.sync();
  t.check(drive.contentUpdateLog, []);
  t.check(await box.read("_content/drive/NoRev.attach/NoRev.remote.md"), "Remote.\n");
});

// A tabbed card returning to one tab finds a `<basename>.md` it has no record
// of; it keeps it and parks the export instead of writing over it.
void test("A single .md of unknown origin is kept when a doc returns to one tab", async (t) => {
  const document: FakeDocument = {
    ...makeDoc({ id: "doc-u", title: "Back", markdown: "unused\n" }),
    tabs: [{ id: "t.0", title: "Menu", markdown: "Soup.\n" }, { id: "t.1", title: "Guests", markdown: "Priya.\n" }],
  };
  const { box, drive, connector } = await docBox({ id: "doc-u", name: "Back", stem: "Back", document });
  await connector.sync();
  await box.write("_content/drive/Back.attach/Back.md", "Someone's notes.\n");
  box.commitAll("stray file");
  delete document.tabs;
  document.exports.set("text/markdown", "Just soup.\n");
  document.structure.revisionId = "rev-2";
  drive.files[0]!.modifiedTime = "2026-04-27T10:00:00Z";
  await connector.sync();
  t.check(await box.read("_content/drive/Back.attach/Back.md"), "Someone's notes.\n");
  t.check(await box.read("_content/drive/Back.attach/Back.remote.md"), "Just soup.\n");
});
