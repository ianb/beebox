// Which Codex home Bee Box's Codex processes get: a developer's `~/.codex` is
// listed by the ChatGPT app, so a machine can give Bee Box a home of its own.

import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { configuredCodexHome, dedicatedCodexHome } from "../../src/lib/codex-home.js";
import { pickBoxSubprocessEnv } from "../../src/lib/subprocess-allowlist.js";
import { codexHomeDir } from "../../src/services/codex-rollout-model.js";

test("the dedicated home applies only once its folder exists, and CODEX_HOME always wins", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "codex-home-"));
  t.check(configuredCodexHome({}, home), undefined);

  await mkdir(dedicatedCodexHome(home), { recursive: true });
  t.check(configuredCodexHome({}, home), join(home, ".local/share/beebox/codex-home"));
  t.check(configuredCodexHome({ CODEX_HOME: "/explicit" }, home), "/explicit");
});

test("a child process and this process's own reads agree on the dedicated home", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "codex-home-"));
  await mkdir(dedicatedCodexHome(home), { recursive: true });
  const saved = { HOME: process.env["HOME"], CODEX_HOME: process.env["CODEX_HOME"] };
  t.teardown(() => { Object.assign(process.env, saved); });
  process.env["HOME"] = home;
  delete process.env["CODEX_HOME"];

  const child = pickBoxSubprocessEnv(process.env, { connectorCreds: false });
  t.check(child["CODEX_HOME"], dedicatedCodexHome(home));
  // The parent reads threads (usage, backup) where the child wrote them.
  t.check(codexHomeDir(undefined), dedicatedCodexHome(home));
  t.check(codexHomeDir(child), dedicatedCodexHome(home));
});
