// # The app bar's landmark menu
//
// The place pill has two menus (plan:box-screen, track 3). The landmark
// menu says where the conversation is and where it can move; the folder menu
// holds the current landmark's directory and what is in it. Box-wide pages live
// on the box screen, which the landmark menu's box row opens.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createTRPCClient } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "@backend/trpc/routers.js";
import { trpc } from "../../../src/lib/trpc/client.js";
import { SwitchMenuBody } from "../../../src/components/AppNav/PlacePill-panels.js";

globalThis.React = React;

/**
 * Render a menu body inside a router and a tRPC client that never answers.
 * React reports render problems through `console.error` (for example a
 * `useLayoutEffect` call during server rendering); any such report fails the
 * test instead of scrolling past.
 */
async function render(element: React.ReactElement): Promise<string> {
  const root = createRootRoute({ staticData: { title: null }, component: () => element });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  const queryClient = new QueryClient();
  const client = createTRPCClient<AppRouter>({ links: [() => () => observable(() => () => {})] });
  const reports: string[] = [];
  const consoleError = console.error;
  console.error = (...args: unknown[]) => { reports.push(args.map(String).join(" ")); };
  try {
    const html = renderToString(React.createElement(trpc.Provider, {
      client, queryClient,
      children: React.createElement(QueryClientProvider, { client: queryClient, children: React.createElement(RouterProvider, { router }) }),
    }));
    if (reports.length > 0) throw new Error(`React reported during render:\n${reports.join("\n")}`);
    return html;
  } finally {
    console.error = consoleError;
  }
}

/** Each menu row as `id: text → href`, in order. */
function rows(html: string): string[] {
  return [...html.matchAll(/<(a|button)\b[^>]*role="menuitem"[^>]*>(.*?)<\/\1>/g)].map((match) => {
    const [tag, , body] = match;
    const id = /\bid="([^"]*)"/.exec(tag)?.[1] ?? "-";
    const href = /\bhref="([^"]*)"/.exec(tag)?.[1];
    const text = (body ?? "").replace(/<[^>]*>/g, "").replace(/&rsquo;/g, "’");
    return href === undefined ? `${id}: ${text}` : `${id}: ${text} → ${href}`;
  });
}

const landmarks = [
  { path: "", dir: "", label: "Box root", symbol: { glyph: "🏠" }, freshCount: 0 },
  { path: "garden/Garden.landmark.card", dir: "garden", label: "Garden", symbol: null, freshCount: 2 },
];
const noop = () => {};

// ## Landmark menu
//
// The box row opens the box screen. It is a plain document navigation, so the
// native shell can intercept it; "Find a landmark" opens the Landmarks page,
// and the line under it glosses the word: "the places you jump to most"
// (plan:front-door, Track E; the row text below runs the two lines together).
// There is no box panel, no Recent files row, and no shortcut rows: those moved
// to the box screen and the folder menu.
void test("The box row opens the box screen.", async (t) => {
  t.check(
    rows(await render(React.createElement(SwitchMenuBody, {
      boxSlug: "test1", boxName: "Test box", currentDir: "garden", landmarks, landmarksFailed: false,
      onRetryLandmarks: noop, problemCount: 1, onSelectLandmark: noop,
    }))),
    [
    "bbx-switch-menu-box: Box: Test box → /test1/box",
    "bbx-switch-menu-landmarks: Find a landmarkthe places you jump to most → /test1/views/_config/interface/landmarks.card",
    "bbx-switch-menu-landmark-first: 🏠Box root",
    "-: 📍Garden✓(current)2",
    "bbx-switch-menu-problems: ⚠ 1 landmark card didn’t parse → /test1/views/_config/interface/landmarks.card",
  ],
  );
});

// ## The sort control comes with search
//
// More than 15 landmarks and the "Switch to" header offers search and a
// sort select (plan:landmark-menu-sort); at 15 or fewer it offers neither,
// and the list stays in recent-chat order. The boxholder lowered the
// threshold from 20 to 15 on 2026-12-06.
void test("The sort control appears only when search does.", async (t) => {
  const controls = async (count: number) => {
    const many = Array.from({ length: count }, (_, i) => ({
      path: `p${i}/P.landmark.card`, dir: `p${i}`, label: `Place ${i}`, symbol: null, freshCount: 0,
    }));
    const html = await render(React.createElement(SwitchMenuBody, {
      boxSlug: "test1", boxName: "Test box", currentDir: null, landmarks: many, landmarksFailed: false,
      onRetryLandmarks: noop, problemCount: 0, onSelectLandmark: noop,
    }));
    const select = /<select[^>]*id="bbx-switch-menu-landmark-order"[^>]*>(.*?)<\/select>/.exec(html)?.[1];
    return {
      search: html.includes('id="bbx-switch-menu-landmark-search-toggle"'),
      sort: select === undefined ? null : [...select.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]),
    };
  };
  t.check(await controls(15), { search: false, sort: null });
  t.check(await controls(16), { search: true, sort: ["Recent chat", "Recent files", "Name", "Folder"] });
});

// ## Folder menu
//
// The folder menu is the directory, Search, Recent files on a chat page, and the
// landmark's links; the landmark card is not a row, because the agent edits it.
// Both of its bodies (`HereMenuBody` outside a chat, the chat's
// `ContextMenuBody`) need the workspace and the Markdown renderer, which do not
// load under plain Node, so they are checked in the browser walk.
