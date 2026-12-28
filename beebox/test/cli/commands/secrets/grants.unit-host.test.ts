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
import { runCopyGrants } from "../../../../src/cli/commands/secrets/provisioning.js";
import { runRemoveSecret, runSetSecret } from "../../../../src/cli/commands/secrets/values.js";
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
  // A command's own catch prints the trapped exit; the real one ends the process there.
  return { exitCode, lines: lines.filter((line) => line !== "__exit__") };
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

/** The box's own copy as a whole, to read and to change as its Admin page would. */
function boxFile(dir: string, slug?: string) {
  const file = join(dir, "boxes", slug ?? "demo", ".config", "beebox", "secrets.json");
  return {
    values: async () => {
      const store = JSON.parse(await readFile(file, "utf-8"));
      return Object.fromEntries(Object.keys(store.secrets).map((name) => [name, store.secrets[name].value]));
    },
    save: async (name: string, entry: { value: string; updated: string }) => {
      const store = JSON.parse(await readFile(file, "utf-8"));
      store.secrets[name] = entry;
      await writeFile(file, JSON.stringify(store));
    },
  };
}
const LATER = "2999-01-01T00:00:00.000Z";

void test("as root, a rotated value reaches every box that is granted it", async (t) => {
  const { dir, layout } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "boxes", "other"));
  await mkdir(join(dir, "boxes", "ungranted"));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  await run(() => runGrantSecret({ ...change, boxOrRoot: "other", layout: layout(0) }));
  // Also over a value the box saved itself: the command names this key.
  await boxFile(dir).save("mistral", { value: "placeholder-own", updated: LATER });

  const rotate = { name: "mistral", agentConfirmed: true, readValue: async () => "placeholder-new" };
  t.check(await run(() => runSetSecret({ ...rotate, layout: layout(0) })), {
    exitCode: undefined,
    lines: [
      "Stored \"mistral\" (15 characters). It is granted to demo, other.",
      "Updated the own key copy of \"demo\".",
      "Updated the own key copy of \"other\".",
    ],
  });
  t.check(await boxFile(dir).values(), { mistral: "placeholder-new" });
  t.check(await boxFile(dir, "other").values(), { mistral: "placeholder-new" });
  t.check(await boxFile(dir, "ungranted").values().catch(() => null), null);
});

void test("without root, a change that reaches a box is refused before it is made", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  const refused = (command: string) => ({
    exitCode: 1,
    lines: [`Nothing changed. This reaches the own key copy of "demo", which only root can write.\nRun it as root:\n  sudo bbx engine secrets ${command}`],
  });
  const master = await readFile(join(dir, "master.json"), "utf-8");
  let asked = false;
  const readValue = async () => { asked = true; return "placeholder-new"; };

  t.check(await run(() => runSetSecret({ name: "mistral", agentConfirmed: true, readValue, layout: layout(1000) })), refused("set mistral --agent-confirmed"));
  t.check(asked, false);
  t.check(await run(() => runRemoveSecret({ name: "mistral", agentConfirmed: true, layout: layout(1000) })), refused("rm mistral --agent-confirmed"));
  t.check(await readFile(join(dir, "master.json"), "utf-8"), master);
  t.check((await boxStore())?.secrets, ["mistral"]);

  // A key no box is granted reaches no copy, so it needs no root.
  t.check((await run(() => runSetSecret({ name: "new", agentConfirmed: true, readValue, layout: layout(1000) }))).exitCode, undefined);
});

void test("without root, a key granted during the prompt is reported as stored in the main store only", async (t) => {
  const { dir, layout } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await run(() => runSetSecret({ name: "late", agentConfirmed: true, readValue: async () => "placeholder-old", layout: layout(1000) }));
  const readValue = async () => {
    await runGrantSecret({ ...change, name: "late", layout: layout(0) });
    return "placeholder-new";
  };
  const result = await run(() => runSetSecret({ name: "late", agentConfirmed: true, readValue, layout: layout(1000) }));
  t.check(result.exitCode, 1);
  t.check(result.lines.at(-1), [
    "Stored \"late\" in the main store, but a box was granted it meanwhile and still lacks the new value. This reaches the own key copy of \"demo\", which only root can write.",
    "Run it as root:",
    "  sudo bbx engine secrets set late --agent-confirmed",
  ].join("\n"));
  t.check(await boxFile(dir).values(), { late: "placeholder-old" });
});

void test("as root, a removed key leaves the box's copy, and the box's own replacement loses only its grant", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  // A copy left behind by an earlier rotation is still the master's key.
  await boxFile(dir).save("mistral", { value: "placeholder-stale", updated: "2020-01-01T00:00:00.000Z" });
  t.check((await run(() => runRemoveSecret({ name: "mistral", agentConfirmed: true, layout: layout(0) }))).exitCode, undefined);
  t.check(await boxStore(), { secrets: [], grants: {} });

  await run(async () => { await setSecret({ name: "openai", value: "placeholder-master" }); await runGrantSecret({ ...change, name: "openai", layout: layout(0) }); });
  await boxFile(dir).save("openai", { value: "placeholder-own", updated: LATER });
  await run(() => runRemoveSecret({ name: "openai", agentConfirmed: true, layout: layout(0) }));
  t.check(await boxStore(), { secrets: ["openai"], grants: {} });
});

void test("a change to one key keeps a later value the box saved for another", async (t) => {
  const { dir, layout } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  await boxFile(dir).save("mistral", { value: "placeholder-own", updated: LATER });
  await setSecret({ name: "openai", value: "placeholder-master" });

  await run(() => runGrantSecret({ ...change, name: "openai", layout: layout(0) }));
  t.check(await boxFile(dir).values(), { mistral: "placeholder-own", openai: "placeholder-master" });
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  t.check(await boxFile(dir).values(), { mistral: "placeholder-value", openai: "placeholder-master" });
});

void test("copy-grants writes the target's copy, or only the master with --no-refresh", async (t) => {
  const { dir, layout } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "boxes", "fresh"));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  const copy = { fromBoxOrRoot: "demo", toBoxOrRoot: "fresh", agentConfirmed: true };

  t.check((await run(() => runCopyGrants({ ...copy, layout: layout(1000) }))).exitCode, 1);
  t.check((await run(() => runCopyGrants({ ...copy, refresh: false, layout: layout(1000) }))).exitCode, undefined);
  t.check(await boxFile(dir, "fresh").values().catch(() => null), null);
  t.check((await run(() => runCopyGrants({ ...copy, layout: layout(0) }))).exitCode, undefined);
  t.check(await boxFile(dir, "fresh").values(), { mistral: "placeholder-value" });
});

void test("a box whose copy cannot be written does not stop the others", async (t) => {
  const { dir, layout } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "boxes", "broken"));
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  await run(() => runGrantSecret({ ...change, boxOrRoot: "broken", layout: layout(0) }));
  const brokenFile = join(dir, "boxes", "broken", ".config", "beebox", "secrets.json");
  const granted = await readFile(brokenFile, "utf-8");
  await writeFile(brokenFile, "not json");
  const result = await run(() => runSetSecret({ name: "mistral", agentConfirmed: true, readValue: async () => "placeholder-new", layout: layout(0) }));
  t.check(result.exitCode, 1);
  t.check(result.lines.at(-1), "The main store is changed, but these boxes still read their old keys: broken.");
  t.check(await boxFile(dir).values(), { mistral: "placeholder-new" });

  // A removal that failed at one copy can be run again to finish it.
  const remove = { name: "mistral", agentConfirmed: true, layout: layout(0) };
  t.check((await run(() => runRemoveSecret(remove))).exitCode, 1);
  await writeFile(brokenFile, granted);
  t.check((await run(() => runRemoveSecret(remove))).exitCode, undefined);
  const after = JSON.parse(await readFile(brokenFile, "utf-8"));
  t.check([after.secrets, after.grants], [{}, {}]);
});

void test("an access level the box lowered stays when another key changes", async (t) => {
  const { dir, layout, boxStore } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await run(() => runGrantSecret({ ...change, access: "agent", layout: layout(0) }));
  const file = join(dir, "boxes", "demo", ".config", "beebox", "secrets.json");
  const store = JSON.parse(await readFile(file, "utf-8"));
  store.grants.demo.mistral = "server";
  await writeFile(file, JSON.stringify(store));
  const rotate = { agentConfirmed: true, readValue: async () => "placeholder-new", layout: layout(0) };

  await setSecret({ name: "openai", value: "placeholder-master" });
  await run(() => runGrantSecret({ ...change, name: "openai", layout: layout(0) }));
  await run(() => runSetSecret({ ...rotate, name: "openai" }));
  await run(() => runSetSecret({ ...rotate, name: "mistral" }));
  t.check((await boxStore())?.grants, { demo: { mistral: "server", openai: "server" } });

  // A grant the box withdrew itself stays withdrawn too.
  const withdrawn = JSON.parse(await readFile(file, "utf-8"));
  delete withdrawn.grants.demo.mistral;
  await writeFile(file, JSON.stringify(withdrawn));
  await run(() => runSetSecret({ ...rotate, name: "openai" }));
  t.check((await boxStore())?.grants, { demo: { openai: "server" } });
  // Granting it again is a decision about the level.
  await run(() => runGrantSecret({ ...change, access: "agent", layout: layout(0) }));
  t.check((await boxStore())?.grants, { demo: { mistral: "agent", openai: "server" } });
});

void test("copy-grants takes box roots, and a box granted the key during the prompt gets the new value", async (t) => {
  const { dir, layout } = await host();
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "boxes", "fresh", "box"), { recursive: true });
  await run(() => runGrantSecret({ ...change, layout: layout(0) }));
  const readValue = async () => {
    await runCopyGrants({ fromBoxOrRoot: "demo", toBoxOrRoot: join(dir, "boxes", "fresh", "box"), agentConfirmed: true, layout: layout(0) });
    return "placeholder-new";
  };
  await run(() => runSetSecret({ name: "mistral", agentConfirmed: true, readValue, layout: layout(0) }));
  t.check(await boxFile(dir, "fresh").values(), { mistral: "placeholder-new" });
});
