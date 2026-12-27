// # Granting and revoking on a unit host
//
// Each box there reads its own copy of the secret store, which only root can
// write. `bbx engine secrets grant`/`revoke` run as root update that copy; run
// as anyone else they change the master, name the command that finishes, and
// fail. The layout is a temp tree and the caller's uid is stated, so no case
// needs real root (the change of account itself is not exercised here).
//
// Values below are obvious placeholders.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runGrantSecret, runRevokeSecret } from "../../../../src/cli/commands/secrets/grants.js";
import { setSecret } from "../../../../src/core/secrets/lifecycle.js";

async function host() {
  const dir = await mkdtemp(join(tmpdir(), "bbx-unit-host-"));
  process.env.BBX_SECRETS_FILE = join(dir, "master.json");
  await mkdir(join(dir, "boxes", "demo"), { recursive: true });
  await setSecret({ name: "mistral", value: "placeholder-value" });
  const layout = (uid: number) => ({ boxesRoot: join(dir, "boxes"), hubHome: join(dir, "hub"), uid });
  const boxStore = async () => {
    const raw = await readFile(join(dir, "boxes", "demo", ".config", "beebox", "secrets.json"), "utf-8").catch(() => null);
    if (raw === null) return null;
    const store = JSON.parse(raw);
    return { secrets: Object.keys(store.secrets), grants: store.grants };
  };
  return { dir, layout, boxStore };
}

async function run(fn: () => Promise<void>) {
  const lines: string[] = [];
  const { log, error } = console;
  const exit = process.exit;
  let exitCode: number | string | undefined;
  console.log = (...args) => { lines.push(args.join(" ")); };
  console.error = (...args) => { lines.push(args.join(" ")); };
  process.exit = (code) => {
    exitCode = code ?? 0;
    throw new Error("__exit__");
  };
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof Error) || e.message !== "__exit__") throw e;
  } finally {
    Object.assign(console, { log, error });
    process.exit = exit;
  }
  return { exitCode, lines };
}

const change = { boxOrRoot: "demo", name: "mistral", agentConfirmed: true };

void test("as root, grant and revoke also write the box's copy", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));

  t.check(await run(() => runGrantSecret({ ...change, layout: layout(0) })), {
    exitCode: undefined,
    lines: ["Granted \"mistral\" to \"demo\" with server access.", "Updated the box's own copy of its keys."],
  });
  t.check(await boxStore(), { secrets: ["mistral"], grants: { demo: { mistral: "server" } } });

  t.check(await run(() => runRevokeSecret({ ...change, layout: layout(0) })), {
    exitCode: undefined,
    lines: ["Revoked \"mistral\" from \"demo\"."],
  });
  t.check(await boxStore(), { secrets: [], grants: {} });
});

void test("without root, each names the command that finishes and fails", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  const stale = (command: string) => [
    "The box \"demo\" still reads its old copy of its keys: only root can write it.",
    "Run this to finish:",
    `  sudo bbx engine secrets ${command}`,
  ].join("\n");

  t.check(await run(() => runGrantSecret({ ...change, access: "agent", layout: layout(1000) })), {
    exitCode: 1,
    lines: ["Granted \"mistral\" to \"demo\" with agent access.", stale("grant demo mistral --access agent --agent-confirmed")],
  });
  t.check(await boxStore(), null);
  await run(() => runGrantSecret({ ...change, access: "agent", layout: layout(0) }));

  t.check(await run(() => runRevokeSecret({ ...change, layout: layout(1000) })), {
    exitCode: 1,
    lines: ["Revoked \"mistral\" from \"demo\".", stale("revoke demo mistral --agent-confirmed")],
  });
  t.check((await boxStore())?.grants, { demo: { mistral: "agent" } });

  // The named command, after the master already lost the grant.
  t.check((await run(() => runRevokeSecret({ ...change, layout: layout(0) }))).exitCode, undefined);
  t.check(await boxStore(), { secrets: [], grants: {} });
  t.check((await run(() => runRevokeSecret({ ...change, layout: layout(0) }))).exitCode, 1);
});

void test("add-box's --no-refresh changes the master only", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));

  t.check(await run(() => runGrantSecret({ ...change, refresh: false, layout: layout(1000) })), {
    exitCode: undefined,
    lines: ["Granted \"mistral\" to \"demo\" with server access."],
  });
  t.check(await boxStore(), null);
});

void test("a box root names its box, not the folder called box", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  const boxRoot = join(dir, "boxes", "demo", "box");
  await mkdir(boxRoot);
  await mkdir(join(dir, "boxes", "box"));

  await run(() => runGrantSecret({ ...change, boxOrRoot: boxRoot, layout: layout(0) }));
  t.check(await boxStore(), { secrets: ["mistral"], grants: { demo: { mistral: "server" } } });
});

void test("a key only the box holds survives a revoke that names it", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  const file = join(dir, "boxes", "demo", ".config", "beebox", "secrets.json");
  const store = JSON.parse(await readFile(file, "utf-8"));
  store.secrets.own = { ...store.secrets.mistral };
  await writeFile(file, JSON.stringify(store));

  t.check((await run(() => runRevokeSecret({ ...change, name: "own", layout: layout(0) }))).exitCode, 1);
  t.check(await boxStore(), { secrets: ["mistral", "own"], grants: { demo: { mistral: "server" } } });
});

void test("the box's own key under a name the master uses for another box survives a revoke", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  await setSecret({ name: "openai", value: "placeholder-master" });
  const file = join(dir, "boxes", "demo", ".config", "beebox", "secrets.json");
  const store = JSON.parse(await readFile(file, "utf-8"));
  store.secrets.openai = { ...store.secrets.mistral, value: "placeholder-own" };
  store.grants.demo.openai = "server";
  await writeFile(file, JSON.stringify(store));

  t.check((await run(() => runRevokeSecret({ ...change, name: "openai", layout: layout(0) }))).exitCode, undefined);
  t.check(await boxStore(), { secrets: ["mistral", "openai"], grants: { demo: { mistral: "server" } } });
});
