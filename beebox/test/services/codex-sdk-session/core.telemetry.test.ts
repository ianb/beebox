// # Codex analytics follow the box setting, default off
//
// Codex sends OpenAI usage analytics unless `analytics.enabled` is false. Those
// events include hashes of the lines a change adds, which OpenAI's docs do not
// mention, so a box opts in with `codexTelemetry: "on"`. The update check and
// feedback upload are off on every run: the box pins Codex's version and never
// files feedback.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { codexSdkConfig, type CodexSdkSessionOptions } from "../../../src/services/codex-sdk-session/core.js";
import { codexCliArgs } from "../../../src/services/codex-binary.js";
import { clearBoxConfigCache } from "../../../src/core/box/config.js";
import * as auth from "../../../src/core/agent/auth-preflight.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { consoleLines } from "../../helpers/console-lines.js";

async function setTelemetry(boxRoot: string, value: unknown) {
  await mkdir(join(boxRoot, "_config"), { recursive: true });
  await writeFile(join(boxRoot, "_config/box.json"), JSON.stringify(value === undefined ? {} : { codexTelemetry: value }));
  clearBoxConfigCache(boxRoot);
}

const fakeTurn = { sessionId: "s", output: "done", resultText: "done", durationMs: 1, status: "completed", error: null, usage: null, items: [] };

// ## The overrides every Codex run gets
void test("The overrides every Codex run gets", async (t) => {
  t.check(codexSdkConfig({ systemPrompt: "be brief", analytics: false, connectedApps: false }), {
    developer_instructions: "be brief",
    analytics: {
      enabled: false,
    },
    features: {
      apps: false,
    },
    feedback: {
      enabled: false,
    },
    check_for_update_on_startup: false,
    // The host account's own Codex memories stay out of a box, and box chats out of them.
    memories: {
      generate_memories: false,
      use_memories: false,
    },
  });

  t.check(codexSdkConfig({ systemPrompt: "", analytics: true, connectedApps: false }).analytics.enabled, true);
});

// Direct CLI calls (plugin install, login, the auth and history app-servers)
// belong to no box. They get the same fixed settings with analytics off; plugin
// installs are themselves analytics events.
void test("Direct CLI calls (plugin install, login, the auth and history app-servers) be...", async (t) => {
  t.check(codexCliArgs(["plugin", "add", "beebox@beebox", "--json"]), [
    "-c",
    "analytics.enabled=false",
    "-c",
    "features.apps=false",
    "-c",
    "feedback.enabled=false",
    "-c",
    "check_for_update_on_startup=false",
    "-c",
    "memories.generate_memories=false",
    "-c",
    "memories.use_memories=false",
    "plugin",
    "add",
    "beebox@beebox",
    "--json",
  ]);
});

// ## Agent runs read the setting
//
// Missing, `"off"`, and an unrecognized value all mean off. Only an explicit
// `"on"` turns analytics on.
void test("Missing, \"off\", and an unrecognized value all mean off.", async (t) => {
  const box = await makeTmpBox();
  const { runCodexAgent } = await t.mockImport("../../../src/core/agent/codex-run/core.ts", {
    "../../../src/core/agent/auth-preflight.ts": { ...auth, checkCodexAuth: async () => {} },
    "../../../src/core/agent/ensure-codex-plugin.ts": { ensureCodexPluginInstalled: async () => {} },
  });
  const seen: boolean[] = [];
  const warnings = consoleLines(t, "warn");
  for (const value of [undefined, "off", "maybe", "on"]) {
    await setTelemetry(box.root, value);
    await runCodexAgent({ boxRoot: box.root, prompt: "test", systemPrompt: "" }, (options: CodexSdkSessionOptions) => {
      seen.push(options.analytics);
      return { id: null, run: async () => fakeTurn };
    });
  }
  t.check(seen, [
    false,
    false,
    false,
    true,
  ]);
  // Only the unrecognized value is logged, so the owner can see it was read as off:
  t.check(warnings(), ['[box-config] Treating invalid codexTelemetry value as off: "maybe"']);

  await box.cleanup();
});

// ## The person's connected services stay out of a box
//
// Codex turns the services connected to the host's ChatGPT account into tools
// (`features.apps`, on by default), and one account serves every box on a host
// (issue 2026-12-25-box-codex-sessions-can-use-the-accounts-connected-apps). A
// job gets them only when its box asked with `codexConnectedApps: "on"`.
void test("A job gets the account's connected services only when its box asks", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const { runCodexAgent } = await t.mockImport("../../../src/core/agent/codex-run/core.ts", {
    "../../../src/core/agent/auth-preflight.ts": { ...auth, checkCodexAuth: async () => {} },
    "../../../src/core/agent/ensure-codex-plugin.ts": { ensureCodexPluginInstalled: async () => {} },
  });
  const seen: Record<string, unknown> = {};
  const warnings = consoleLines(t, "warn");
  for (const value of ["missing", "off", "maybe", "on"]) {
    await box.write("_config/box.json", JSON.stringify(value === "missing" ? {} : { codexConnectedApps: value }));
    clearBoxConfigCache(box.root);
    await runCodexAgent({ boxRoot: box.root, prompt: "test", systemPrompt: "" }, (options: CodexSdkSessionOptions) => {
      seen[value] = codexSdkConfig(options).features;
      return { id: null, run: async () => fakeTurn };
    });
  }
  t.check(seen, { missing: { apps: false }, off: { apps: false }, maybe: { apps: false }, on: { apps: true } });
  t.check(warnings(), ['[box-config] Treating invalid codexConnectedApps value as off: "maybe"']);
});
