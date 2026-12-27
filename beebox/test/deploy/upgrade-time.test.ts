// # Ubuntu's daily upgrade runs at night in the boxes' timezone
//
// An upgrade can restart the hub and cut off a chat that is answering
// (issues/closed/bugs/2026-12-25-ubuntu-auto-upgrade-restarts-hub-during-deploy.md).
// `bbx-upgrade-time` writes the timer's drop-in from the boxes' own settings.
// The commands it runs are stand-ins here; systemd itself was checked by hand
// on an Ubuntu 24.04 VM.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** A host whose boxes have these `_config/box.json` texts. Returns a function that runs the helper. */
async function host(t: Test, boxes: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "upgrade-time-"));
  t.teardown(() => rm(dir, { recursive: true }));
  for (const [slug, config] of Object.entries(boxes)) {
    await mkdir(join(dir, "boxes", slug, "box/.git"), { recursive: true });
    await mkdir(join(dir, "boxes", slug, "box/_config"), { recursive: true });
    await writeFile(join(dir, "boxes", slug, "box/_config/box.json"), config);
  }
  const commands: Record<string, string> = {
    systemctl: `case "$1" in cat|is-active|is-enabled) ;; *) echo "$*" >> ${dir}/calls ;; esac`,
    // Knows the zones a real host would accept.
    "systemd-analyze": 'case "$2" in *" America/Chicago"|*" Europe/Paris") exit 0 ;; *) exit 1 ;; esac',
    runuser: 'shift 3; exec "$@"',
    timeout: 'shift; exec "$@"',
  };
  await mkdir(join(dir, "bin"));
  for (const [name, body] of Object.entries(commands)) {
    await writeFile(join(dir, "bin", name), `#!/usr/bin/env bash\n${body}\n`);
    await chmod(join(dir, "bin", name), 0o755);
  }
  await writeFile(join(dir, "calls"), "");
  return async () => {
    await run("bash", ["deploy/server-bin/bbx-upgrade-time"], {
      env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH ?? ""}`, BBX_UPGRADE_TIME_BOXES_DIR: `${dir}/boxes`, BBX_UPGRADE_TIME_UNITS_DIR: `${dir}/units`, BBX_UPGRADE_TIME_STAMPS_DIR: `${dir}/stamps` },
    });
    const dropIn = await readFile(join(dir, "units/apt-daily-upgrade.timer.d/beebox.conf"), "utf8");
    const calls = await readFile(join(dir, "calls"), "utf8");
    return { times: dropIn.split("\n").filter((line) => line.startsWith("OnCalendar=")), calls: calls.trim().split("\n") };
  };
}

// Stopped first: a daemon-reload fires a running timer whose new time has passed.
test("the timezone most boxes use decides, and a repeat changes nothing", async (t) => {
  const deploy = await host(t, { a: '{"timezone":"Europe/Paris"}', b: '{"timezone":"America/Chicago"}', c: '{"timezone":"America/Chicago"}' });
  const once = { times: ["OnCalendar=", "OnCalendar=*-*-* 03:20:00 America/Chicago"], calls: ["stop apt-daily-upgrade.timer", "daemon-reload", "start apt-daily-upgrade.timer"] };
  t.check(await deploy(), once);
  // The second start is a no-op on a running timer.
  t.check(await deploy(), { ...once, calls: [...once.calls, "start apt-daily-upgrade.timer"] });
});

test("a missing, broken or hostile timezone is passed over", async (t) => {
  const deploy = await host(t, { a: "{}", b: "not json", c: '{"timezone":"UTC\\nOnCalendar=*:*"}', d: '{"timezone":"Mars/Base"}', e: '{"timezone":"Europe/Paris"}' });
  t.check((await deploy()).times, ["OnCalendar=", "OnCalendar=*-*-* 03:20:00 Europe/Paris"]);
});

test("with no usable timezone the server's own is used", async (t) => {
  const deploy = await host(t, { a: "{}" });
  t.check((await deploy()).times, ["OnCalendar=", "OnCalendar=*-*-* 03:20:00"]);
});

// It runs commands as box users, and the deploy's environment holds the hub's
// secrets. The deploy's PATH also lacks /usr/sbin, where `runuser` is.
test("the deploy runs it with a clean environment and the system PATH", async (t) => {
  const deploySh = await readFile("deploy/deploy.sh", "utf8");
  t.check(deploySh, any(String).includes("env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/local/sbin/bbx-upgrade-time ||"));
});
