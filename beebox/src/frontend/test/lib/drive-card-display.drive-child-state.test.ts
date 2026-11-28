// # What a mirrored folder says about each of its children
//
// The `gfolder` view shows the directory it mounts with one column added: what
// each child is to Drive. That column is `driveChildState`
// (`frontend/src/lib/drive-card-display.ts`), a pure lookup over the two fields
// `status.browse` already reports per card — `type` and `conflict`.
//
// Pure on purpose. The view shows **box state**, never a live Drive listing, so
// the column has exactly as much authority as the cards on disk. A child reads
// "synced" because its own card says so.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import {
  DRIVE_CHILD_BADGES,
  driveChildState,
} from "../../src/lib/drive-card-display.js";

/** The label the column would show for a `status.browse` card entry. */
function column(card: { type: string; conflict?: boolean; syncProblem?: string }): string {
  return DRIVE_CHILD_BADGES[driveChildState(card)].label;
}

// ## A Doc or a Sheet is content the box holds both ends of
void test("A Doc or a Sheet is content the box holds both ends of", async (t) => {
  t.check(column({ type: "gdoc" }), "synced");
});

// ## A conflicted child says so instead of passing as synced
//
// The whole reason the column exists (plan failure mode: "renderer shows a child
// as synced while its sync failed"). `conflict: true` is the child's own field,
// read off the child — a mount can have no `error` for a listing that succeeded
// while one child's content sync did not.
void test("The whole reason the column exists (plan failure mode:", async (t) => {
  t.check(column({ type: "gdoc", conflict: true }), "conflict");

  t.check(DRIVE_CHILD_BADGES[driveChildState({ type: "gsheet", conflict: true })], {
    label: "conflict",
    tone: "danger",
    title: "The last sync could not reconcile the box and Drive copies.",
  });
});

// ## A Doc with an unpushed edit says so
//
// The connector refuses a push that could delete the doc's tabs, and records
// why in the card's `sync_problem` (plan:gdoc-tabs). The column must not show
// such a card as synced. A conflict wins: it is the state the boxholder acts on
// first.
void test("A Doc whose edit was not pushed shows that, unless it is also in conflict", async (t) => {
  t.check(column({ type: "gdoc", syncProblem: "This Google Doc now has 3 tabs." }), "not pushed");
  t.check(column({ type: "gdoc", conflict: true, syncProblem: "This Google Doc now has 3 tabs." }), "conflict");
});

// ## Pointers and nested mounts are distinct kinds, not degraded files
void test("Pointers and nested mounts are distinct kinds, not degraded files", async (t) => {
  t.check(column({ type: "glink" }), "pointer");

  t.check(column({ type: "gfolder" }), "subfolder mount");

  // A pointer is never "synced": nothing was copied, so calling it synced would
  // promise a local copy that does not exist.

  t.check(column({ type: "glink", conflict: true }), "pointer");
});

// ## A card Drive knows nothing about is named, not hidden
//
// Someone can write a doc into a mirrored directory. The mirror leaves it alone,
// and the column says that rather than implying the mirror covers it.
void test("Someone can write a doc into a mirrored directory.", async (t) => {
  t.check(column({ type: "doc" }), "not a Drive card");
});

// ## Every state has a badge
//
// The column renders `DRIVE_CHILD_BADGES[state]`, so a state added without an
// entry would render `undefined` at runtime. Pin the coverage.
void test("The column renders DRIVECHILDBADGES[state], so a state added without an entry...", async (t) => {
  t.check(DRIVE_CHILD_BADGES, {
    synced: { label: "synced", tone: "success", title: "Content is mirrored two-way with Drive." },
    conflict: { label: "conflict", tone: "danger", title: "The last sync could not reconcile the box and Drive copies." },
    "sync-problem": { label: "not pushed", tone: "warning", title: "A local edit was not pushed to Drive." },
    pointer: { label: "pointer", tone: "info", title: "Nothing is copied — the card records where the item lives." },
    subfolder: { label: "subfolder mount", tone: "accent", title: "A mirrored Drive folder of its own." },
    "not-drive": { label: "not a Drive card", tone: "neutral", title: "The mirror leaves this card alone." },
  });
});
