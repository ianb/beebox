// # Closing a child card is Back
//
// Close goes back in history only when that shows the card the child was opened
// from. When the history entry has fallen behind the screen, it closes in place.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { childClosesWithBack, childReturnIndex } from "../../../../../src/components/chat/workspace/WorkspaceProvider/child-actions.js";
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
  t.check(childReturnIndex(opening), 4);
  const entry = { ...entryFor(child), childReturnIndex: 4 };
  t.check(childClosesWithBack({ entry, index: 5, viewport: "desktop" }), true);
  // Another entry came between
  t.check(childClosesWithBack({ entry, index: 6, viewport: "desktop" }), false);
  // The width changed
  t.check(childClosesWithBack({ entry, index: 5, viewport: "mobile" }), false);
  // The entry was rewritten
  t.check(childClosesWithBack({ entry: entryFor(child), index: 5, viewport: "desktop" }), false);
});

void test("an entry that shows something else is not remembered", async (t) => {
  t.check(childReturnIndex({ ...opening, entry: entryFor(open(shelf, { path: "calendar" })) }), undefined);
  t.check(childReturnIndex({ ...opening, entry: undefined }), undefined);
});

void test("a tab of its own is not a child", async (t) => {
  t.check(childReturnIndex({ ...opening, after: open(shelf, { path: "fern" }) }), undefined);
});
