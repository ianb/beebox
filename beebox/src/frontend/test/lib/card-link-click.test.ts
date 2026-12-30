// # A click on a card link
//
// Inside a workspace card, Cmd-click or Ctrl-click adds a tab behind. Where
// there are no tabs, the browser keeps those clicks.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { cardLinkClick } from "../../src/lib/card-link-click.js";

const click = { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 0 };

void test("which click does what", async (t) => {
  t.check(cardLinkClick(click, true), "open");
  t.check(cardLinkClick({ ...click, metaKey: true }, true), "background");
  t.check(cardLinkClick({ ...click, ctrlKey: true }, true), "background");
  t.check(cardLinkClick({ ...click, metaKey: true }, false), "browser");
  t.check(cardLinkClick({ ...click, shiftKey: true }, true), "browser");
  t.check(cardLinkClick({ ...click, button: 1 }, true), "browser");
});
