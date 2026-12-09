// # Registering the Codex plugin without hijacking the machine
//
// The `beebox` plugin marketplace is one entry in the developer's global
// Codex state, and every checkout on the machine — main, each worktree, the temp
// checkout the hourly full suite runs in — reaches this code. So the installer's
// job is not "make it point at me"; it is "make sure a working registration
// exists", and only claim it when there isn't one.

import { symlink } from "node:fs/promises";
import * as path from "node:path";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { installCodexPlugin, CodexPluginInstallError, stableMarketplaceRoot } from "../../../src/core/agent/ensure-codex-plugin.js";
import { PACKAGE_ROOT } from "../../../src/lib/package-root.js";
import { consoleLines } from "../../helpers/console-lines.js";

/** A fake `codex`, recording what was asked of it. */
function fakeCodex(responses: (args: string[]) => string) {
  const calls: string[] = [];
  const run = async (args: string[]): Promise<string> => {
    calls.push(args.join(" "));
    return responses(args);
  };
  // `<root>` rather than the real path: the assertions below are literal text,
  // and a developer's absolute home path is not committable (path-leak-check).
  return { run, get calls(): string[] { return calls.map((call) => call.replaceAll(PACKAGE_ROOT, "<root>")); } };
}

/** What `codex plugin list --json` prints for one installed plugin. */
function listing(fields: { version: string; path: string }): string {
  return JSON.stringify({
    installed: [{ pluginId: "beebox-codex@beebox", version: fields.version, source: { path: fields.path } }],
  });
}

/** What `codex plugin marketplace list --json` prints for one marketplace. */
function marketplaces(source: string | null): string {
  return JSON.stringify({
    marketplaces: source === null ? [] : [{ name: "beebox", marketplaceSource: { source } }],
  });
}

/** A real plugin root, so "the path still exists" means what it says. */
const PLUGIN_ROOT = `${PACKAGE_ROOT}/plugins/beebox-codex`;

class FakeCodexFailureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FakeCodexFailureError";
  }
}

// A registration at the expected version whose root still exists is left alone,
// whichever checkout owns it. This is the worktree case: a session in one
// worktree must not re-point the entry at itself while another checkout is using
// it, so the only command that runs is the question.
void test("A registration at the expected version whose root still exists is left alone,...", async (t) => {
  const codex = fakeCodex(() => listing({ version: "0.1.1", path: PLUGIN_ROOT }));
  await installCodexPlugin(codex.run);

  t.check(codex.calls, [
    "plugin list --json --marketplace beebox",
  ]);
});

// Codex cachebusters are build metadata, not a wire-contract version change, so
// they do not make every fresh process re-register the global marketplace:
void test("Codex cachebusters are build metadata, not a wire-contract version change, so...", async (t) => {
  const codex = fakeCodex(() => listing({
    version: "0.1.1+codex.local-20260831-120000",
    path: PLUGIN_ROOT,
  }));
  await installCodexPlugin(codex.run);

  t.check(codex.calls, [
    "plugin list --json --marketplace beebox",
  ]);
});

// Since codex-cli 0.153.4 the list also carries the account's remote plugins,
// whose `source` has an `id` and no `path`. Only our own entry needs a path; a
// parser that demanded one everywhere failed every chat query behind it:
void test("Since codex-cli 0.153.4 the list also carries the account's remote plugins, w...", async (t) => {
  const codex = fakeCodex(() => JSON.stringify({
    installed: [
      { pluginId: "github@openai-curated-remote", version: "0.1.12", source: { source: "remote", id: "plugin_connector_1p_x" } },
      { pluginId: "beebox-codex@beebox", version: "0.1.1", source: { source: "local", path: PLUGIN_ROOT } },
    ],
  }));
  await installCodexPlugin(codex.run);

  t.check(codex.calls, [
    "plugin list --json --marketplace beebox",
  ]);
});

// Our own entry without a local path is a registration this module does not
// understand, and it re-registers rather than trusting it:
void test("Our own entry without a local path is a registration this module does not und...", async (t) => {
  const warnings = consoleLines(t, "warn");
  const codex = fakeCodex((args) => {
    if (args[1] === "list") return JSON.stringify({
      installed: [{ pluginId: "beebox-codex@beebox", version: "0.1.1", source: { source: "remote", id: "plugin_x" } }],
    });
    return "{}";
  });
  await installCodexPlugin(codex.run);

  t.check(codex.calls.at(-1), "plugin add beebox-codex@beebox --json");
  // The log tells an operator which listing entry was not understood:
  t.check(warnings(), ["[codex-plugin] our plugin is listed without a local path; re-registering: { source: 'remote', id: 'plugin_x' }"]);

  // The plugin not being installed here is a different fact from the registration
  // being broken, and collapsing the two is how a checkout hijacks the entry: if
  // "absent" meant "re-register at me", every fresh worktree would still claim the
  // marketplace. An existing marketplace whose root is on disk is one we can just
  // install from.

  const borrow = fakeCodex((args) => {
    if (args[1] === "list") return JSON.stringify({ installed: [] });
    if (args[1] === "marketplace") return marketplaces(PACKAGE_ROOT);
    return "{}";
  });
  await installCodexPlugin(borrow.run);

  t.check(borrow.calls, [
    "plugin list --json --marketplace beebox",
    "plugin marketplace list --json",
    "plugin add beebox-codex@beebox --json",
  ]);

  // When there is no marketplace to install from — or its root is gone — this
  // checkout registers one. Someone has to.

  const claim = fakeCodex((args) => {
    if (args[1] === "list") return JSON.stringify({ installed: [] });
    if (args[1] === "marketplace") return marketplaces("/nonexistent/deleted-temp-checkout");
    return "{}";
  });
  await installCodexPlugin(claim.run);

  t.check(claim.calls.slice(-2), [
    "plugin marketplace add <root> --json",
    "plugin add beebox-codex@beebox --json",
  ]);
});

// **The regression case.** A temp checkout registered the marketplace and was
// then deleted, so `codex plugin list` — the very first thing the installer
// does — is the command the dangling entry breaks. The old installer treated
// that as fatal and threw, which meant it could never repair what it had caused;
// every `codex plugin …` command on the machine stayed broken until a human ran
// the removal by hand. Now the failed list *is* the repair signal.
void test("The regression case. A temp checkout registered the marketplace and was then...", async (t) => {
  const warnings = consoleLines(t, "warn");
  const codex = fakeCodex((args) => {
    if (args[1] === "list") {
      // What Codex prints once the registered marketplace root is gone.
      throw new FakeCodexFailureError("marketplace root does not contain a supported manifest");
    }
    return "{}";
  });
  await installCodexPlugin(codex.run);

  t.check(codex.calls, [
    "plugin list --json --marketplace beebox",
    "plugin remove beebox-codex@beebox --json",
    "plugin marketplace remove beebox --json",
    "plugin marketplace add <root> --json",
    "plugin add beebox-codex@beebox --json",
  ]);
  // The log names the failed list as the reason for re-registering:
  t.check(warnings(), ["[codex-plugin] `codex plugin list` failed; re-registering the marketplace: FakeCodexFailureError: marketplace root does not contain a supported manifest"]);

  // The removals are best-effort — they run when the state is already broken, so
  // "nothing to remove" and "too broken to remove cleanly" are both fine. Only the
  // `add` has to succeed.

  const brokenCleanup = fakeCodex((args) => {
    if (args[1] === "list" || args[1] === "remove" || args[2] === "remove") throw new FakeCodexFailureError("no");
    return "{}";
  });
  await installCodexPlugin(brokenCleanup.run);

  t.check(brokenCleanup.calls.slice(-2), [
    "plugin marketplace add <root> --json",
    "plugin add beebox-codex@beebox --json",
  ]);
  t.check(warnings(), ["[codex-plugin] `codex plugin list` failed; re-registering the marketplace: FakeCodexFailureError: no"]);
});

// A registration whose path is gone gets the same repair even when the list
// itself still answers — a stale entry naming a culled worktree.
void test("A registration whose path is gone gets the same repair even when the list its...", async (t) => {
  const warnings = consoleLines(t, "warn");
  const codex = fakeCodex((args) => (
    args[1] === "list" ? listing({ version: "0.1.1", path: "/nonexistent/culled-worktree/plugins/beebox-codex" }) : "{}"
  ));
  await installCodexPlugin(codex.run);

  t.check(codex.calls.slice(-1), [
    "plugin add beebox-codex@beebox --json",
  ]);

  // A version that isn't the one this checkout ships is also a re-point: the
  // plugin's wire contract is what the running code assumes.

  const stale = fakeCodex((args) => (
    args[1] === "list" ? listing({ version: "0.0.9", path: PLUGIN_ROOT }) : "{}"
  ));
  await installCodexPlugin(stale.run);

  await t.checkText(JSON.stringify(stale.calls.length), "5");

  // When the `add` itself fails there is nothing left to try, and the caller gets a
  // typed error with the cause attached rather than a raw exec failure.

  const dead = fakeCodex(() => { throw new FakeCodexFailureError("codex: command not found"); });
  const caught = await installCodexPlugin(dead.run).catch((e: unknown) => e);

  t.check([caught instanceof CodexPluginInstallError, caught instanceof Error ? caught.message : ""], [
    true,
    "Could not install the Bee Box Codex plugin",
  ]);
  // The failed list is logged before the install gives up:
  t.check(warnings(), ["[codex-plugin] `codex plugin list` failed; re-registering the marketplace: FakeCodexFailureError: codex: command not found"]);
});

// ## A registration that survives deploys
//
// Production runs each deploy from its own release directory and points one
// symlink at the live one; old releases are pruned. A marketplace registered at
// the release path dangled a few deploys later, and the next Codex use had to
// repair it. The installer registers the symlinked path instead, which follows
// every switch:
void test("A package running from a deploy release registers the deploy's stable link", async (t) => {
  const root = t.testdir({ "beebox.releases": { "20261209T000000Z-abc": { beebox: {} }, "20261208T000000Z-def": { beebox: {} } }, checkout: { beebox: {} } });
  await symlink(path.join(root, "beebox.releases", "20261209T000000Z-abc"), path.join(root, "beebox"), "dir");
  const live = path.join(root, "beebox.releases", "20261209T000000Z-abc", "beebox");
  const stale = path.join(root, "beebox.releases", "20261208T000000Z-def", "beebox");
  const checkout = path.join(root, "checkout", "beebox");
  const relative = (p: string) => path.relative(root, p);

  t.check({
    live: relative(stableMarketplaceRoot(live)),
    // A release the link does not point at is not the live one; registering the
    // link from it would install whatever the live release holds.
    stale: relative(stableMarketplaceRoot(stale)),
    // A checkout or worktree is not a release layout and registers itself.
    checkout: relative(stableMarketplaceRoot(checkout)),
  }, {
    live: "beebox/beebox",
    stale: "beebox.releases/20261208T000000Z-def/beebox",
    checkout: "checkout/beebox",
  });
});
