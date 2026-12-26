// # Adding a key the machine already holds
//
// The store keeps one value per name for every box, so typing a new value for a
// name another box uses replaces that box's key. The add form did this without a
// word (issues/bugs/2026-09-21-granting-an-existing-key-to-a-box-is-hidden-and-unguided.md).
// These are the names it warns about and what the warning says.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HeldNotice } from "../../../src/components/admin/SecretsSection/forms.js";
import { heldElsewhere } from "../../../src/components/admin/SecretsSection/grant.js";

globalThis.React = React;

type Machine = Parameters<typeof heldElsewhere>[0];
type MachineSecret = Machine["secrets"][number];

function secret(name: string, fields: Partial<MachineSecret>): MachineSecret {
  return { name, hasValue: true, updated: "2026-12-26T00:00:00Z", grants: {}, uses: { builtin: [], observed: [] }, probe: null, ...fields };
}

const noticeText = (name: string, held: { boxes: string[]; grantable: boolean }): string =>
  renderToStaticMarkup(React.createElement(HeldNotice, { name, held })).replaceAll(/<[^>]+>/g, "");

test("a held name is one with a value that this box has no grant for", (t) => {
  const machine: Machine = {
    thisBox: "home",
    boxes: ["garden", "home"],
    scope: "machine",
    secrets: [
      secret("openai", { grants: { home: "server" } }),
      secret("mistral", { grants: { garden: "server", attic: "agent" } }),
      secret("weatherapi", { hasValue: false }),
      secret("publish-token", { grants: { garden: "server" }, shareable: false, owningBox: "garden" }),
    ],
  };
  // `openai` is this box's own, so saving it is an ordinary rotation.
  // `weatherapi` is an empty slot: a save replaces nothing.
  t.check([...heldElsewhere(machine, ["openai"])], [
    ["mistral", { boxes: ["attic", "garden"], grantable: true }],
    ["publish-token", { boxes: ["garden"], grantable: false }],
  ]);
  t.end();
});

// The words are a choice. They must name the boxes affected, and send the person
// to the grant form only when it offers the key.
test("the warning names the boxes and the way to use the stored key", (t) => {
  t.check(noticeText("mistral", { boxes: ["attic", "garden"], grantable: true }), "This machine already has a key named mistral, used by attic, garden. To use it in this box, choose it under “Grant a key this machine already has”.Saving a value here replaces that key for every box that uses it.");
  t.check(noticeText("publish-token", { boxes: ["garden"], grantable: false }), "This machine already has a key named publish-token, used by garden. Another box owns it, so this box cannot use it.Saving a value here replaces that key for every box that uses it.");
  t.end();
});
