// # Closing a child card is Back
//
// Close goes back in history only when that shows the card the child was opened
// from. When the history entry has fallen behind the screen, it closes in place.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { childClosesWithBack, childReturn, openAction, openHistory } from "../../../../../src/components/chat/workspace/WorkspaceProvider/child-actions.js";
import { createEmptyWorkspaceState } from "../../../../../src/components/chat/workspace/state-model.js";
import { reduceWorkspace } from "../../../../../src/components/chat/workspace/state-reducer.js";
import { serializeWorkspaceState } from "../../../../../src/components/chat/workspace/storage.js";
import type { WorkspaceState } from "../../../../../src/components/chat/workspace/state-types.js";

const open = (state: WorkspaceState, card: { path: string; from?: string }) => reduceWorkspace(state, { type: "openCard", at: 1, viewport: "desktop",
  target: { path: card.path, viewer: null, params: {}, viewState: null }, label: card.path, ...(card.from === undefined ? {} : { from: card.from }) }).state;
const entryFor = (state: WorkspaceState) => ({ scope: "s", identity: "i", snapshot: serializeWorkspaceState(state), revision: 1, viewport: "desktop" as const });

const shelf = open(createEmptyWorkspaceState(), { path: "shelf" });
const child = open(shelf, { path: "fern", from: "shelf" });
const opening = { before: shelf, after: child, path: "fern", viewport: "desktop" as const, entry: entryFor(shelf), index: 4 };

void test("the entry before the child is remembered, and close goes back to it", async (t) => {
  t.check(childReturn(opening), { path: "fern", index: 4 });
  const entry = { ...entryFor(child), childReturn: { path: "fern", index: 4 } };
  t.check(childClosesWithBack({ path: "fern", entry, index: 5, viewport: "desktop" }), true);
  // The child in the other pane
  t.check(childClosesWithBack({ path: "moss", entry, index: 5, viewport: "desktop" }), false);
  // Another entry came between
  t.check(childClosesWithBack({ path: "fern", entry, index: 6, viewport: "desktop" }), false);
  // The width changed
  t.check(childClosesWithBack({ path: "fern", entry, index: 5, viewport: "mobile" }), false);
  // The entry was rewritten
  t.check(childClosesWithBack({ path: "fern", entry: entryFor(child), index: 5, viewport: "desktop" }), false);
});

void test("an entry that shows something else is not remembered", async (t) => {
  t.check(childReturn({ ...opening, entry: entryFor(open(shelf, { path: "calendar" })) }), undefined);
  t.check(childReturn({ ...opening, entry: undefined }), undefined);
});

void test("a tab of its own is not a child", async (t) => {
  t.check(childReturn({ ...opening, after: open(shelf, { path: "fern" }) }), undefined);
});

void test("a child that shows another view of itself adds no step to Back", async (t) => {
  const entry = { ...entryFor(child), childReturn: { path: "fern", index: 4 } };
  const at = (path: string) => ({ before: child, viewport: "desktop" as const, entry, index: 5,
    action: openAction({ target: { path, viewer: "raw", params: {}, viewState: null }, hint: { from: "fern" }, viewport: "desktop" }) });
  t.check(openHistory(at("fern")), { childReturn: { path: "fern", index: 4 } });
  t.check(openHistory(at("moss")).replace, false);
});
