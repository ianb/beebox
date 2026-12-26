// The studio's Settings specimen keeps a heading outline with no skipped
// level (axe `heading-order`): the landmark picker's `h4` sits under an `h3`,
// as it does on the back of a card.

// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { SystemThemePanel } from "../../../../../src/pages/dev/components/ThemeStudioHarness/cards.js";

void test("no heading level is skipped", async (t) => {
  const view = await mount(h(SystemThemePanel));
  const levels = [...view.container.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((el) => Number(el.tagName.slice(1)));
  t.check(levels, [2, 3, 4]);
  await view.unmount();
});
