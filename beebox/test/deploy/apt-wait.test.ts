// # A deploy waits for Ubuntu's automatic upgrade
//
// The upgrade holds apt's lock, and an install that meets it fails the deploy
// after the new release is live (2026-12-28). `bbx-apt-wait` waits for the
// upgrade's services and sets apt's own lock timeout. systemctl and sleep are
// stand-ins here; the real apt was checked by hand on an Ubuntu 24.04 VM.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Run the helper on a host whose upgrade service runs for the first `busy` looks. */
async function waitWith(t: Test, { busy, limit }: { busy: number; limit: number }) {
  const dir = await mkdtemp(join(tmpdir(), "apt-wait-"));
  t.teardown(() => rm(dir, { recursive: true }));
  await mkdir(join(dir, "bin"));
  await writeFile(join(dir, "looks"), "");
  const commands: Record<string, string> = {
    // As systemd answers: one state a line, and exit 3 when a unit is not active.
    systemctl: `echo x >> ${dir}/looks; echo inactive; if [ "$(wc -l < ${dir}/looks)" -le ${String(busy)} ]; then echo activating; else echo inactive; fi; exit 3`,
    sleep: "exit 0",
  };
  for (const [name, body] of Object.entries(commands)) {
    await writeFile(join(dir, "bin", name), `#!/usr/bin/env bash\n${body}\n`);
    await chmod(join(dir, "bin", name), 0o755);
  }
  const conf = join(dir, "lock-timeout");
  const { stdout, stderr } = await run("bash", ["deploy/server-bin/bbx-apt-wait"], {
    env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH ?? ""}`, BBX_APT_WAIT_CONF: conf, BBX_APT_WAIT_LIMIT_SECONDS: String(limit) },
  });
  return { stdout, stderr, conf: await readFile(conf, "utf8") };
}

const conf = '// Written by bbx-apt-wait on each deploy.\nDPkg::Lock::Timeout "120";\n';

test("an idle host is not waited for", async (t) => {
  t.check(await waitWith(t, { busy: 0, limit: 900 }), { stdout: "", stderr: "", conf });
});

test("a running upgrade is waited for, up to the limit", async (t) => {
  const waiting = "  Waiting for Ubuntu's automatic upgrade to finish...\n";
  t.check(await waitWith(t, { busy: 3, limit: 900 }), { stdout: `${waiting}  It finished after 15s\n`, stderr: "", conf });
  t.check(await waitWith(t, { busy: 99, limit: 10 }), {
    stdout: waiting, stderr: "  WARNING: Ubuntu's automatic upgrade still runs after 10s; going on\n", conf,
  });
});
