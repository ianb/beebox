// A focused card has no tab row, so its controls carry arrows to the pane's
// other tabs. Each arrow names the tab it opens.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { byRole, mount } from "../../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { PaneControls, type AdjacentTabNames } from "../../../../src/components/chat/workspace/PaneControls.js";

async function controls({ focused, adjacent }: { focused: boolean; adjacent: AdjacentTabNames }) {
  const pressed: string[] = [];
  const view = await mount(h(PaneControls, { pane: "left", mobile: false, focused, adjacent, pdfMenu: null,
    onAction: (action) => pressed.push(action), onStep: (step) => pressed.push(step), barControls: h("button", { "aria-label": "Bar" }) }));
  const names = [...view.container.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"));
  return { view, pressed, names };
}

void test("a focused card's arrows name the tabs they open", async (t) => {
  const { view, pressed, names } = await controls({ focused: true, adjacent: { previous: "Soup", next: "Bread" } });
  t.teardown(() => view.unmount());
  t.check(names, ["Bar", "Previous tab: Soup", "Next tab: Bread", "Back to split"]);
  for (const name of names) await view.act(() => byRole(view.container, { role: "button", name: name ?? "" }).click());
  t.check(pressed, ["previous", "next", "backToSplit"]);
});

void test("a lone tab has no arrows, and neither does a card beside its tab row", async (t) => {
  const lone = await controls({ focused: true, adjacent: null });
  t.teardown(() => lone.view.unmount());
  t.check(lone.names, ["Bar", "Back to split"]);
  const split = await controls({ focused: false, adjacent: { previous: "Soup", next: "Bread" } });
  t.teardown(() => split.view.unmount());
  t.check(split.names, ["Move right", "Focus card", "Minimize cards"]);
});
