// Holding the display on is best-effort: a caller's capture must never fail,
// wait or stay alive because of it.

import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { holdDisplayOn } from "../../lib/display-wake.js";

const MODULE = join(import.meta.dirname, "../../lib/display-wake.ts");

/** A stand-in for `caffeinate` that records its arguments, then keeps running. */
async function fakeCaffeinate(dir: string): Promise<{ command: string; calls: () => Promise<string> }> {
  const command = join(dir, "caffeinate");
  const log = join(dir, "calls");
  await writeFile(command, `#!/bin/sh\necho "$@" > "${log}"\nexec sleep 20\n`);
  await chmod(command, 0o755);
  const calls = async () => {
    for (let i = 0; i < 100; i++) {
      const text = await readFile(log, "utf8").catch(() => "");
      if (text !== "") return text.trim();
      await delay(50);
    }
    return "";
  };
  return { command, calls };
}

void test("On macOS it wakes and holds the display until this process ends; elsewhere it runs nothing", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "display-wake-"));
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  const fake = await fakeCaffeinate(dir);
  holdDisplayOn({ platform: "linux", command: join(dir, "missing") })();
  const release = holdDisplayOn({ platform: "darwin", command: fake.command });
  t.teardown(release);
  t.check(await fake.calls(), `-u -d -w ${String(process.pid)}`);
});

void test("A wake that cannot start is silent, and releasing it is safe", async (t) => {
  const release = holdDisplayOn({ platform: "darwin", command: "/nonexistent/caffeinate" });
  await delay(100); // The spawn error arrives later, as an event; unhandled, it would end this process.
  t.check(release(), undefined);
});

// Plain Node, as `bin/browse` loads it. An unreleased hold must not keep a finished command alive.
void test("The module loads without tsx, and an unreleased hold does not keep the process alive", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "display-wake-"));
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  const command = join(dir, "caffeinate");
  await writeFile(command, "#!/bin/sh\nexec sleep 8\n");
  await chmod(command, 0o755);
  const script = join(dir, "hold.ts");
  await writeFile(script, `import { holdDisplayOn } from ${JSON.stringify(MODULE)};\nholdDisplayOn({ platform: "darwin", command: ${JSON.stringify(command)} });\nconsole.log("done");\n`);
  const { stdout } = await promisify(execFile)(process.execPath, [script], { timeout: 7000 });
  t.check(stdout, "done\n");
});
