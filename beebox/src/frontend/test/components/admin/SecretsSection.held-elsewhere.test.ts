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
import { HeldNotice, SecretValueForm, type HeldCheck } from "../../../src/components/admin/SecretsSection/forms.js";
import { heldElsewhere, type HeldKey } from "../../../src/components/admin/SecretsSection/grant.js";
import { trpc } from "../../../src/lib/trpc/client.js";

globalThis.React = React;

type Machine = Parameters<typeof heldElsewhere>[0];
type MachineSecret = Machine["secrets"][number];

function secret(name: string, fields: Partial<MachineSecret>): MachineSecret {
  return { name, hasValue: true, updated: "2026-12-26T00:00:00Z", grants: {}, uses: { builtin: [], observed: [] }, probe: null, ...fields };
}

const noticeText = (name: string, held: HeldKey): string =>
  renderToStaticMarkup(React.createElement(HeldNotice, { name, held })).replaceAll(/<[^>]+>/g, "");

test("a held name is one whose value another box uses, or that this box has no grant for", (t) => {
  const machine: Machine = {
    thisBox: "home",
    boxes: ["garden", "home"],
    scope: "machine",
    secrets: [
      secret("openai", { grants: { home: "server" } }),
      secret("deepgram", { grants: { home: "server", garden: "server" } }),
      secret("mistral", { grants: { garden: "server", attic: "agent" } }),
      secret("weatherapi", { hasValue: false }),
      secret("publish-token", { grants: { garden: "server" }, shareable: false, owningBox: "garden" }),
    ],
  };
  // `openai` is this box's own, so saving it is an ordinary rotation. `deepgram`
  // is this box's too, but a save there also changes the key garden uses.
  // `weatherapi` is an empty slot: a save replaces nothing.
  t.check([...heldElsewhere(machine, ["openai", "deepgram"])], [
    ["deepgram", { boxes: ["garden"], thisBox: "granted" }],
    ["mistral", { boxes: ["attic", "garden"], thisBox: "grantable" }],
    ["publish-token", { boxes: ["garden"], thisBox: "owned" }],
  ]);
  t.end();
});

// The words are a choice. They must name the boxes affected, and send the person
// to the grant form only when it offers the key.
test("the warning names the boxes and the way to use the stored key", (t) => {
  t.check(noticeText("mistral", { boxes: ["attic", "garden"], thisBox: "grantable" }), "This machine already has a key named mistral, used by attic, garden. To use it in this box, choose it under “Grant a key this machine already has”.Saving a value here replaces that key for every box that uses it.");
  t.check(noticeText("publish-token", { boxes: ["garden"], thisBox: "owned" }), "This machine already has a key named publish-token, used by garden. Another box owns it, so this box cannot use it.Saving a value here replaces that key for every box that uses it.");
  t.check(noticeText("deepgram", { boxes: ["garden"], thisBox: "granted" }), "This machine already has a key named deepgram, used by this box and by garden.Saving a value here replaces that key for every box that uses it.");
  t.end();
});

// The names come from a list the page may have kept from before. Until it is
// known to be current, a save could replace a key another box added since.
test("nothing can be saved while the list of names is refreshing or failed", async (t) => {
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const saveIsOff = (state: HeldCheck["state"]): boolean => {
    const queryClient = new QueryClient();
    const form = React.createElement(SecretValueForm, {
      fixedName: null, hints: undefined, ids: { name: "n", value: "v", note: "o", grant: "g", access: "a", submit: "save" },
      heldCheck: { held: new Map(), state, handleRetry: () => {} }, onSaved: () => {},
    });
    const html = renderToStaticMarkup(React.createElement(trpc.Provider, {
      client: trpc.createClient({ links: [] }), queryClient,
      children: React.createElement(QueryClientProvider, { client: queryClient }, form),
    }));
    return /<button[^>]*id="save"[^>]*>/.exec(html)?.[0].includes("disabled=\"\"") ?? false;
  };
  t.check([saveIsOff("current"), saveIsOff("checking"), saveIsOff("failed")], [false, true, true]);
});
