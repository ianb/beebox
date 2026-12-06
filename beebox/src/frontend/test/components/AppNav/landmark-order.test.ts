// # The place menu's landmark orders
//
// `orderLandmarks` turns the menu's rows (which arrive in recent-chat order)
// into the chosen order: recent chat, recent files, name, or folder. See
// `src/components/AppNav/landmark-order.ts` and
// `plan:landmark-menu-sort`. The stored choice is per box and
// falls back to recent chat.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { orderLandmarks, type OrderedEntry } from "../../../src/components/AppNav/landmark-order.js";
import { readLandmarkOrder, writeLandmarkOrder } from "../../../src/components/AppNav/landmark-order-pref.js";
import type { SwitchLandmark } from "../../../src/components/AppNav/PlacePill-landmarks.js";

function lm(dir: string, label: string): SwitchLandmark {
  return { path: dir === "" ? "" : `${dir}/${label}.landmark.card`, dir, label, symbol: null, freshCount: 0 };
}

// Recent-chat order, as the server sends it.
const rows = [
  lm("_content/work", "Work"),
  lm("", "Box root"),
  lm("_content/hobbies/birding", "Birding"),
  lm("_content/family/school/soccer", "Soccer team"),
  lm("_content/family", "Family"),
  lm("_content/hobbies/reading", "Reading list"),
  lm("_content/family/trips", "Trips"),
];

/** Each entry as one line: indent, then the label or `[folder]`. */
function lines(entries: OrderedEntry[]): string[] {
  return entries.map((entry) => "  ".repeat(entry.depth)
    + (entry.kind === "folder" ? `[${entry.label}/]` : entry.landmark.label));
}

void test("recent chat keeps the server's order", (t) => {
  t.check(lines(orderLandmarks(rows, { order: "chat", latest: undefined })), [
    "Work", "Box root", "Birding", "Soccer team", "Family", "Reading list", "Trips",
  ]);
  t.end();
});

// Landmarks with no file change keep their chat order, after those with one.
// Until the activity arrives, the chat order stands.
void test("recent files puts the newest change first", (t) => {
  const latest = { "_content/family/trips": 30, "_content/hobbies/birding": 20, "": 10 };
  t.check(lines(orderLandmarks(rows, { order: "files", latest })), [
    "Trips", "Birding", "Box root", "Work", "Soccer team", "Family", "Reading list",
  ]);
  t.check(lines(orderLandmarks(rows, { order: "files", latest: undefined })), [
    "Work", "Box root", "Birding", "Soccer team", "Family", "Reading list", "Trips",
  ]);
  t.end();
});

// Alphabetical over every row: the root has no special place.
void test("name sorts every row by label", (t) => {
  t.check(lines(orderLandmarks(rows, { order: "name", latest: undefined })), [
    "Birding", "Box root", "Family", "Reading list", "Soccer team", "Trips", "Work",
  ]);
  t.end();
});

// Folder: path order. A landmark inside another landmark's directory indents
// under it (Soccer team sits in `family/school`, which is no landmark, so it
// is one step under Family). Two landmarks sharing a folder that is not a
// landmark get a header for it (`hobbies`).
void test("folder groups landmarks by where they sit", (t) => {
  t.check(lines(orderLandmarks(rows, { order: "folder", latest: undefined })), [
    "Box root",
    "Family",
    "  Soccer team",
    "  Trips",
    "[hobbies/]",
    "  Birding",
    "  Reading list",
    "Work",
  ]);
  t.end();
});

// A header's label is relative to the landmark above it, and its rows indent
// one step past it.
void test("a folder inside a landmark is named relative to that landmark", (t) => {
  const nested = [
    lm("_content/work", "Work"),
    lm("_content/work/clients/bakery", "Bakery site"),
    lm("_content/work/clients/library", "Library app"),
  ];
  t.check(lines(orderLandmarks(nested, { order: "folder", latest: undefined })), [
    "Work",
    "  [clients/]",
    "    Bakery site",
    "    Library app",
  ]);
  t.end();
});

// A landmark deeper inside a shared folder belongs to that folder's group
// too, so it sits under the header rather than before it.
void test("a folder group holds deeper landmarks as well", (t) => {
  const deep = [
    lm("_content/work", "Work"),
    lm("_content/work/clients/a/alpha", "Alpha"),
    lm("_content/work/clients/b", "Beta"),
    lm("_content/work/clients/c", "Gamma"),
  ];
  t.check(lines(orderLandmarks(deep, { order: "folder", latest: undefined })), [
    "Work",
    "  [clients/]",
    "    Alpha",
    "    Beta",
    "    Gamma",
  ]);
  t.end();
});

// The header names the deepest folder all its landmarks share.
void test("a folder header names the deepest shared folder", (t) => {
  const shared = [
    lm("_content/work", "Work"),
    lm("_content/work/clients/a/x", "Ex"),
    lm("_content/work/clients/a/y", "Why"),
  ];
  t.check(lines(orderLandmarks(shared, { order: "folder", latest: undefined })), [
    "Work",
    "  [clients/a/]",
    "    Ex",
    "    Why",
  ]);
  t.end();
});

// The stored order is per box; anything unknown reads as recent chat.
void test("the stored order is per box and defaults to recent chat", (t) => {
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  const realWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: fakeStorage } });
  t.teardown(() => {
    if (realWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", realWindow);
  });

  writeLandmarkOrder("alpha", "folder");
  store.set("landmark-menu-order:beta", "sideways");
  t.check(
    { alpha: readLandmarkOrder("alpha"), beta: readLandmarkOrder("beta"), gamma: readLandmarkOrder("gamma") },
    { alpha: "folder", beta: "chat", gamma: "chat" },
  );
  t.end();
});
