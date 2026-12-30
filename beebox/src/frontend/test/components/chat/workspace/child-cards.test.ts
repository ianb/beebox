// # Child cards
//
// A link inside a card opens the target on top of that card, in the same tab.
// Closing the child shows the card below. One level only: a link inside a child
// opens a tab. The names below are a made-up shelf of plants.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createEmptyWorkspaceState, normalizeWorkspaceState, projectWorkspace, workspaceTabPaths } from "../../../../src/components/chat/workspace/state-model.js";
import { reduceWorkspace } from "../../../../src/components/chat/workspace/state-reducer.js";
import { parseWorkspaceState, serializeWorkspaceState } from "../../../../src/components/chat/workspace/storage.js";
import type { Viewport, WorkspaceAction, WorkspaceState } from "../../../../src/components/chat/workspace/state-types.js";

const target = (path: string) => ({ path, viewer: null, params: {}, viewState: null });
type Open = Partial<Omit<Extract<WorkspaceAction, { type: "openCard" }>, "type">>;
let clock = 0;
const open = (state: WorkspaceState, { path, ...rest }: { path: string } & Open) =>
  reduceWorkspace(state, { type: "openCard", target: target(path), label: path, at: ++clock, viewport: "desktop", ...rest }).state;
const act = (state: WorkspaceState, action: WorkspaceAction) => reduceWorkspace(state, action).state;

/** What a person sees: the strip, and the card in front. */
const viewOn = (viewport: Viewport, state: WorkspaceState) => ({
  strip: viewport === "mobile" ? workspaceTabPaths(state, { viewport }) : [...workspaceTabPaths(state, { viewport, pane: "left" }), ...workspaceTabPaths(state, { viewport, pane: "right" })],
  front: projectWorkspace(state, viewport).foregroundPath,
});
const view = (state: WorkspaceState) => viewOn("desktop", state);
const shelf = () => open(createEmptyWorkspaceState(), { path: "shelf" });
const browsing = () => open(shelf(), { path: "fern", from: "shelf" });

void test("a link opens over its card, and closing shows that card", async (t) => {
  t.check(view(browsing()), { strip: ["shelf"], front: "fern" });
  const closed = act(browsing(), { type: "closeTab", path: "fern", viewport: "desktop" });
  t.check(view(closed), { strip: ["shelf"], front: "shelf" });
  t.check(Object.keys(closed.tabs), ["shelf"]);
});

void test("the same on a phone", async (t) => {
  const state = open(open(createEmptyWorkspaceState(), { path: "shelf", viewport: "mobile" }), { path: "fern", from: "shelf", viewport: "mobile" });
  t.check(viewOn("mobile", state), { strip: ["shelf"], front: "fern" });
  t.check(viewOn("mobile", act(state, { type: "closeTab", path: "fern", viewport: "mobile" })), { strip: ["shelf"], front: "shelf" });
});

void test("the child waits on its tab while another is shown", async (t) => {
  const away = open(browsing(), { path: "calendar" });
  t.check(view(away), { strip: ["shelf", "calendar"], front: "calendar" });
  t.check(view(act(away, { type: "selectTab", path: "shelf", at: 99, viewport: "desktop" })), { strip: ["shelf", "calendar"], front: "fern" });
});

void test("one level: a link in the child opens a tab", async (t) => {
  t.check(view(open(browsing(), { path: "source", from: "fern" })), { strip: ["shelf", "source"], front: "source" });
});

void test("a link in the child to the card below closes the child", async (t) => {
  const back = open(browsing(), { path: "shelf", from: "fern" });
  t.check(view(back), { strip: ["shelf"], front: "shelf" });
  t.check(Object.keys(back.tabs), ["shelf"]);
});

void test("a person going to the card below closes the child; the agent opening it keeps the child, as a tab", async (t) => {
  t.check(view(open(browsing(), { path: "shelf" })), { strip: ["shelf"], front: "shelf" });
  t.check(view(open(browsing(), { path: "shelf", keepChild: true })), { strip: ["shelf", "fern"], front: "shelf" });
});

void test("a link to a card open elsewhere goes to it", async (t) => {
  const state = act(open(shelf(), { path: "calendar" }), { type: "selectTab", path: "shelf", at: 99, viewport: "desktop" });
  t.check(view(open(state, { path: "calendar", from: "shelf" })), { strip: ["shelf", "calendar"], front: "calendar" });
});

void test("a background tab changes nothing in view", async (t) => {
  t.check(view(open(shelf(), { path: "fern", from: "shelf", background: true })), { strip: ["shelf", "fern"], front: "shelf" });
  t.check(view(open(browsing(), { path: "moss", from: "fern", background: true })), { strip: ["shelf", "moss"], front: "fern" });
});

void test("a child can take a tab of its own", async (t) => {
  t.check(view(act(browsing(), { type: "promoteTab", path: "fern", at: 99 })), { strip: ["shelf", "fern"], front: "fern" });
});

void test("closing, moving and renaming the card below carry the child", async (t) => {
  t.check(act(browsing(), { type: "closeTab", path: "shelf", viewport: "desktop" }).tabs, {});
  const moved = act(browsing(), { type: "moveActive", pane: "left" });
  t.check(moved.panes.right.paths, ["shelf", "fern"]);
  t.check(view(moved), { strip: ["shelf"], front: "fern" });
  const renamed = act(browsing(), { type: "retargetCard", fromPath: "shelf", target: target("bench") });
  t.check(view(renamed), { strip: ["bench"], front: "fern" });
});

void test("the thirteenth tab does not take the card below the one in view", async (t) => {
  let state = browsing();
  for (let n = 0; n < 13; n++) state = open(state, { path: `note-${n}`, from: "fern", background: true });
  t.check({ front: view(state).front, tabs: view(state).strip.length, kept: view(state).strip[0] }, { front: "fern", tabs: 12, kept: "shelf" });
});

void test("the arrows of a focused card step over children", async (t) => {
  const state = act(open(browsing(), { path: "calendar" }), { type: "focusPane", pane: "left" });
  t.check(view(act(state, { type: "stepTab", pane: "left", step: "next", at: 99 })).front, "fern");
});

void test("a reload keeps the child; a child of a missing card is a tab", async (t) => {
  const state = browsing();
  t.check(parseWorkspaceState(serializeWorkspaceState(state)).state, state);
  const { shelf: _shelf, ...tabs } = state.tabs;
  t.check(view(normalizeWorkspaceState({ ...state, tabs })), { strip: ["fern"], front: "fern" });
});

void test("a background open of a child waiting on another tab makes it a tab", async (t) => {
  const away = open(browsing(), { path: "calendar" });
  t.check(view(open(away, { path: "fern", from: "calendar", background: true })), { strip: ["shelf", "fern", "calendar"], front: "calendar" });
});

void test("closing a tab shows its neighbor in the strip, not a child", async (t) => {
  const tabs = open(open(shelf(), { path: "calendar" }), { path: "shelf" });
  const source = open(open(tabs, { path: "fern", from: "shelf" }), { path: "source", from: "fern" });
  t.check(view(source).strip, ["shelf", "calendar", "source"]);
  t.check(view(act(source, { type: "closeTab", path: "source", viewport: "desktop" })).front, "calendar");
});

void test("a child restored on a phone stays in front when the window widens, and closing it there shows its card", async (t) => {
  const minimized = act(browsing(), { type: "showChat", pane: "left", viewport: "desktop" });
  const phone = act(act(minimized, { type: "setViewport", viewport: "mobile" }), { type: "restoreCards", viewport: "mobile" });
  t.check(view(act(phone, { type: "setViewport", viewport: "desktop" })).front, "fern");
  const closed = act(browsing(), { type: "closeTab", path: "fern", viewport: "desktop" });
  t.check(viewOn("mobile", act(closed, { type: "setViewport", viewport: "mobile" })).front, "shelf");
});
