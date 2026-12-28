// # The Web browser row in the avatar menu
//
// The avatar menu has a "Web browser" row after Admin that opens the box's shared
// browser at `/<box>/browser/` in a new tab (plan:shared-browser,
// Track E). The page is served by the engine, not the app's router, so the row
// is a plain link: a router link would try to render the path inside the app.

// First, and bare: React DOM must load after the happy-dom window exists.
import { byId, byRole, mount } from "../../helpers/dom-harness.js";
import * as React from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { ProfileMenu } from "../../../src/components/AppNav/nav.js";
import { PointSelectionButton, PointSelectionMenuItem } from "../../../src/components/AppNav/PointSelection.js";
import { PointSelectionProvider } from "../../../src/components/point-selection-context.js";

globalThis.React = React;

void test("The Web browser row follows Admin and opens /<box>/browser/ in a new tab", async (t) => {
  const menu = React.createElement(ProfileMenu, { user: null, boxSlug: "test1", standalone: false, onToggleDebugLog: () => {}, onToggleSourceView: () => {} });
  const root = createRootRoute({ staticData: { title: null }, component: () => menu });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/test1/chat"] }) });
  await router.load();
  const view = await mount(React.createElement(RouterProvider, { router }));
  t.teardown(() => view.unmount());
  await view.act(() => { byRole(view.container, { role: "button", name: "Menu" }).click(); });
  // The open menu is portalled to the document body.
  const row = byId(document.body, "bbx-profile-menu-browser");
  t.check(
    {
      text: row.textContent,
      href: row.getAttribute("href"),
      target: row.getAttribute("target"),
      rel: row.getAttribute("rel"),
      after: row.previousElementSibling?.id,
    },
    { text: "Web browser", href: "/test1/browser/", target: "_blank", rel: "noopener noreferrer", after: "bbx-profile-menu-admin" },
  );
});

// ## Sign out is a row for a login session only
//
// An agent's browser acts as the owner with the browse key, which is not a login:
// the server refuses to sign it out (issue 2026-10-09-browse-key-is-not-a-signed-in-owner).
void test("Sign out shows for a signed-in person and not for an agent's browser", async (t) => {
  const signOutShown = async (agentBrowsing: boolean): Promise<boolean> => {
    const user = { email: "owner@example.com", name: "Owner", isOwner: true, hasPassword: !agentBrowsing, agentBrowsing };
    const menu = React.createElement(ProfileMenu, { user, boxSlug: "test1", standalone: false, onToggleDebugLog: () => {}, onToggleSourceView: () => {} });
    const root = createRootRoute({ staticData: { title: null }, component: () => menu });
    const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/test1/chat"] }) });
    await router.load();
    const view = await mount(React.createElement(RouterProvider, { router }));
    await view.act(() => { view.container.querySelector("button")?.click(); });
    byId(document.body, "bbx-profile-menu-reload");
    const shown = document.querySelector("#bbx-profile-menu-sign-out") !== null;
    await view.unmount();
    return shown;
  };
  t.check([await signOutShown(false), await signOutShown(true)], [true, false]);
});

// ## Select content on a phone
//
// The app bar has no room for the button there, so the way in is a menu row.
// The bar's button then shows as the way out.
void test("Select content is a menu row on a narrow window only, and starts the mode", async (t) => {
  const realMatchMedia = window.matchMedia;
  t.teardown(() => { window.matchMedia = realMatchMedia; });
  const show = (wide: boolean) => {
    window.matchMedia = (query) => Object.assign(new EventTarget(), {
      matches: wide, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    });
    return mount(React.createElement(PointSelectionProvider, null,
      React.createElement(PointSelectionButton, { standalone: false }),
      React.createElement(PointSelectionMenuItem, { standalone: false })));
  };
  const labels = (container: HTMLElement) => [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);

  const desktop = await show(true);
  t.check(labels(desktop.container), ["Select content"]);
  await desktop.unmount();

  const phone = await show(false);
  t.teardown(() => phone.unmount());
  t.check(phone.container.querySelector("#bbx-point-select")?.classList.contains("hidden"), true);
  await phone.act(() => { byId(phone.container, "bbx-profile-menu-point-select").click(); });
  t.check(labels(phone.container), ["Done selecting"]);
  t.check(phone.container.querySelector("#bbx-point-select")?.classList.contains("hidden"), false);
});
