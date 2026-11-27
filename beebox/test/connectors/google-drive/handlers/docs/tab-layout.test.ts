// # Which file mirrors which Google Docs tab
//
// `planTabFiles` assigns each tab of a tabbed doc a Markdown file under
// `tabs/`. The rules that matter keep an unpushed edit bound to the tab it was
// made in (plan:gdoc-tabs, Track 3): a dirty file never moves, a deleted tab's
// dirty file is an orphan whose path stays reserved, and a clean file follows
// its tab's title.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import {
  planTabFiles,
  tabFileMap,
  type TabFileMap,
} from "../../../../../src/connectors/google-drive/handlers/docs/tab-layout.js";

const none: ReadonlySet<string> = new Set();

void test("First sync: top-level tabs under tabs/, a child tab under its parent's stem", async (t) => {
  const plan = planTabFiles({
    tabs: [
      { id: "t.0", title: "Menu" },
      { id: "t.1", title: "Guests" },
      { id: "t.2", title: "Seating", parentId: "t.1" },
    ],
    previous: {},
    dirty: none,
  });
  t.check(plan, {
    assignments: [
      { tab: { id: "t.0", title: "Menu" }, file: "tabs/Menu.md" },
      { tab: { id: "t.1", title: "Guests" }, file: "tabs/Guests.md" },
      { tab: { id: "t.2", title: "Seating", parentId: "t.1" }, file: "tabs/Guests/Seating.md" },
    ],
    orphans: [],
    removed: [],
  });
});

void test("Duplicate titles at one level are numbered in document order; unsafe characters are stripped", async (t) => {
  const plan = planTabFiles({
    tabs: [{ id: "t.0", title: "Notes" }, { id: "t.1", title: "Notes" }, { id: "t.2", title: "a/b: c?" }],
    previous: {},
    dirty: none,
  });
  t.check(plan.assignments.map((a) => a.file), ["tabs/Notes.md", "tabs/Notes_2.md", "tabs/ab_c.md"]);
});

const synced: TabFileMap = {
  "tabs/Menu.md": { tabId: "t.0", title: "Menu" },
  "tabs/Guests.md": { tabId: "t.1", title: "Guests" },
};

// A clean file follows a rename; a dirty one stays put and stays bound to the
// tab id, so the push still reaches the renamed tab.
void test("A renamed tab moves its clean file, and keeps its dirty file in place", async (t) => {
  const tabs = [{ id: "t.0", title: "Food" }, { id: "t.1", title: "Guests" }];
  t.check(planTabFiles({ tabs, previous: synced, dirty: none }).assignments[0], {
    tab: { id: "t.0", title: "Food" },
    file: "tabs/Food.md",
    movedFrom: "tabs/Menu.md",
  });
  t.check(planTabFiles({ tabs, previous: synced, dirty: new Set(["tabs/Menu.md"]) }).assignments[0], {
    tab: { id: "t.0", title: "Food" },
    file: "tabs/Menu.md",
  });
});

void test("A deleted tab's clean file is removed", async (t) => {
  const plan = planTabFiles({ tabs: [{ id: "t.1", title: "Guests" }], previous: synced, dirty: none });
  t.check(plan.removed, ["tabs/Menu.md"]);
  t.check(plan.orphans, []);
});

// The case from plan review: delete Menu while its file has an edit, then
// create a different tab named Menu. Over two syncs the old edit must stay
// bound to the deleted tab, and the new tab must get its own file.
void test("A new tab named like a deleted one never inherits the deleted tab's pending edit", async (t) => {
  const dirty = new Set(["tabs/Menu.md"]);
  const tabs = [{ id: "t.1", title: "Guests" }, { id: "t.5", title: "Menu" }];
  const first = planTabFiles({ tabs, previous: synced, dirty });
  t.check(first, {
    assignments: [
      { tab: { id: "t.1", title: "Guests" }, file: "tabs/Guests.md" },
      { tab: { id: "t.5", title: "Menu" }, file: "tabs/Menu_2.md" },
    ],
    orphans: [{ file: "tabs/Menu.md", record: { tabId: "t.0", title: "Menu" } }],
    removed: [],
  });
  const second = planTabFiles({ tabs, previous: tabFileMap(first), dirty });
  t.check(second, first);
});

// On a case-insensitive filesystem (macOS by default) `Menu.md` and `menu.md`
// are one file; two tabs sharing it would get one edit pushed into both.
void test("Titles that differ only in case get different files", async (t) => {
  const plan = planTabFiles({ tabs: [{ id: "t.0", title: "Menu" }, { id: "t.1", title: "menu" }], previous: {}, dirty: none });
  t.check(plan.assignments.map((a) => a.file), ["tabs/Menu.md", "tabs/menu_2.md"]);
});
