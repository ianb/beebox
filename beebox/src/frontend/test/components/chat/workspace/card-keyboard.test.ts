// # The keyboard on a full-screen card
//
// A page that opens on a full-screen card gives that card the keyboard, so its
// own keys work at once. It never takes the keyboard from a person who types.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mount } from "../../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { giveCardKeyboard } from "../../../../src/components/chat/workspace/card-keyboard.js";
import { workspacePanelId } from "../../../../src/components/chat/workspace/address.js";

const path = "_content/Garden.doc.card";

async function focusAfter({ draft, dictating, on }: { draft?: string; dictating?: boolean; on: string }) {
  const view = await mount(h("div", null,
    h("textarea", { id: "bbx-composer-input", defaultValue: draft ?? "", readOnly: dictating === true }),
    h("input", { id: "search" }),
    h("div", { id: workspacePanelId(path), tabIndex: 0 })));
  document.getElementById(on)?.focus();
  giveCardKeyboard(path);
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  const focused = document.activeElement?.id;
  await view.unmount();
  return focused === workspacePanelId(path) ? "card" : focused;
}

void test("an empty message box gives the card the keyboard", async (t) => {
  t.check(await focusAfter({ on: "bbx-composer-input" }), "card");
  // Removing a marked passage leaves a space.
  t.check(await focusAfter({ on: "bbx-composer-input", draft: " " }), "card");
});

void test("a draft, dictation, or another field keeps it", async (t) => {
  t.check(await focusAfter({ on: "bbx-composer-input", draft: "Is the soil dry?" }), "bbx-composer-input");
  t.check(await focusAfter({ on: "bbx-composer-input", dictating: true }), "bbx-composer-input");
  t.check(await focusAfter({ on: "search" }), "search");
});
