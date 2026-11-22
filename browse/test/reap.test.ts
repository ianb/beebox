// # When `bin/browse` reaps superseded daemons
//
// A sweep spawns `ps` and loads `bin/process-cleanup.ts` through tsx, so it runs
// only after a command that started a new daemon, or `close`
// (plan:browse-per-command-cost).

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { daemonGenerationChanged, daemonPid } from "../src/reap.ts";

// ## A new pid after the command is a new generation; the same pid or none is not
void test("A new pid after the command is a new generation; the same pid or none is not", async (t) => {
  t.check(
    {
      firstStart: daemonGenerationChanged(null, 41),
      replaced: daemonGenerationChanged(40, 41),
      same: daemonGenerationChanged(41, 41),
      closedOrNeverStarted: daemonGenerationChanged(41, null),
    },
    { firstStart: true, replaced: true, same: false, closedOrNeverStarted: false },
  );
});

// ## The pid file is read as written, alive or not
void test("The pid file is read as written, alive or not", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "browse-reap-"));
  t.teardown(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "default.pid"), "39740\n");
  writeFileSync(join(dir, "junk.pid"), "not a pid");
  t.check(
    { written: daemonPid(dir, "default"), junk: daemonPid(dir, "junk"), missing: daemonPid(dir, "other") },
    { written: 39740, junk: null, missing: null },
  );
});

// ## Under plain node, `bin/browse` starts and the reaper loads
//
// `bin/browse` runs `node browse/src/cli.ts` with no tsx preload, so a hot-path
// module Node's type stripping cannot load (a `.js` specifier, non-erasable
// syntax) breaks every command. `bin/process-cleanup.ts` imports `.js`
// specifiers that type stripping cannot resolve, so the reap loads it through
// tsx's `tsImport`; a failure there is swallowed (best-effort) and shown only
// under BROWSE_TRACE, so this is what notices it. Both run as plain-node
// children: this file itself runs under tap's tsx loader. The worktree name
// matches no process, so the sweep reads the process table and kills nothing.
const REPO = join(import.meta.dirname, "..", "..");

void test("Under plain node, bin/browse starts and the reaper loads", async (t) => {
  const version = spawnSync(join(REPO, "bin", "browse"), ["--version"], { cwd: REPO, encoding: "utf8" });
  const reapScript = `import { reapIfNewDaemon } from ${JSON.stringify(join(REPO, "browse", "src", "reap.ts"))};
await reapIfNewDaemon({ socketDir: "/nonexistent", session: "default", before: null, closed: true });`;
  const reap = spawnSync("node", ["--input-type=module", "-e", reapScript], {
    cwd: REPO,
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "", BROWSE_WORKTREE: "browse-reap-test-no-such-worktree", BROWSE_TRACE: "1" },
  });
  t.check(
    { version: { status: version.status, stdout: version.stdout.split(" ")[0] }, reap: { status: reap.status, stderr: reap.stderr } },
    { version: { status: 0, stdout: "agent-browser" }, reap: { status: 0, stderr: "browse-trace: reap\n" } },
  );
});
