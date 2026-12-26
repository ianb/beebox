// # `copy-grants`: provisioning a new box
//
// What `deploy/add-box.sh --secrets-from` runs: the new box gets the grants
// another box holds. Values are obvious placeholders.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCopyGrants } from "../../../src/cli/commands/secrets/provisioning.js";
import { listSecrets, setAndGrantSecret } from "../../../src/core/secrets/lifecycle.js";

/** Run a `run*` action with console output captured and `process.exit` trapped. */
async function runCaptured(fn: () => Promise<unknown>) {
  const logs: string[] = [];
  const errors: string[] = [];
  const origLog = console.log;
  const origError = console.error;
  const origExit = process.exit;
  let exitCode: number | string | undefined;
  console.log = (...args) => { logs.push(args.join(" ")); };
  console.error = (...args) => { errors.push(args.join(" ")); };
  process.exit = (code?: number | string | null) => { exitCode = code ?? 0; throw new Error("__test_process_exit__"); };
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof Error) || e.message !== "__test_process_exit__") throw e;
  } finally {
    console.log = origLog;
    console.error = origError;
    process.exit = origExit;
  }
  return { logs, errors, exitCode };
}

// Access levels come across unchanged; a single-box secret is skipped with a note
// rather than failing the run, because the new box needs its own token.
void test("copy-grants shares what another box holds and skips single-box secrets", async (t) => {
  const saved = process.env.BBX_SECRETS_FILE;
  const dir = await mkdtemp(join(tmpdir(), "bbx-copy-grants-"));
  t.teardown(async () => {
    if (saved === undefined) delete process.env.BBX_SECRETS_FILE;
    else process.env.BBX_SECRETS_FILE = saved;
    await rm(dir, { recursive: true, force: true });
  });
  process.env.BBX_SECRETS_FILE = join(dir, "secrets.json");
  await setAndGrantSecret({ name: "mistral", value: "placeholder-mistral", slug: "alpha", access: "server" });
  await setAndGrantSecret({ name: "bucket-token/alpha", value: "placeholder-bucket-token", slug: "alpha", access: "server", owningBox: "alpha", shareable: false });
  await setAndGrantSecret({ name: "mistral/gamma", value: "placeholder-gamma", slug: "gamma", access: "server", owningBox: "gamma", shareable: false });

  const copied = await runCaptured(() => runCopyGrants({ fromBoxOrRoot: "alpha", toBoxOrRoot: "delta", agentConfirmed: true }));
  t.check(copied.logs, [
    'Granted "mistral" to "delta" with server access (from "alpha").',
    'Skipped "bucket-token/alpha" — single-box secret (belongs to "alpha") — set this box up with its own.',
  ]);

  // Two ways to copy nothing are deliberately worded differently, because
  // `deploy/add-box.sh` reads them: a source with **no grants at all** is a machine
  // that predates the store; a source whose grants are **all single-box** is not.

  const noGrants = await runCaptured(() => runCopyGrants({ fromBoxOrRoot: "zeta", toBoxOrRoot: "delta", agentConfirmed: true }));
  const onlySingle = await runCaptured(() => runCopyGrants({ fromBoxOrRoot: "gamma", toBoxOrRoot: "delta", agentConfirmed: true }));
  t.check(noGrants.logs[0], 'Nothing copied: "zeta" has no grants at all.');
  t.check(onlySingle.logs[0], 'Nothing copied: every grant "gamma" holds is single-box.');

  // The store still holds one copy of the shared key, now granted to both boxes:

  const listing = await listSecrets();
  t.check(listing.map((entry) => ({ name: entry.name, grants: Object.keys(entry.grants) })), [
    { name: "bucket-token/alpha", grants: ["alpha"] },
    { name: "mistral", grants: ["alpha", "delta"] },
    { name: "mistral/gamma", grants: ["gamma"] },
  ]);
});
