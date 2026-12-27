// # The deploy's box canary survives a hub restart
//
// The canary step of `deploy.sh` runs on the server and asks the hub to start
// one box. It made one request, so a hub restart in that second failed a good
// deploy; the server's daily package upgrade restarts the hub for a few seconds
// (issues/closed/bugs/2026-12-25-ubuntu-auto-upgrade-restarts-hub-during-deploy.md).
// The test runs that step's own lines with a `curl` that answers from a script.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Run the canary step. `answers` is one `<curl exit> <http code> <body>` per request; the last one repeats. */
async function runCanary(t: Test, answers: string[]): Promise<{ exit: number | null; requests: number }> {
  const dir = await mkdtemp(join(tmpdir(), "canary-"));
  t.teardown(() => rm(dir, { recursive: true }));
  const deploySh = await readFile("deploy/deploy.sh", "utf8");
  const start = deploySh.indexOf("    # (2) Canary:");
  const end = deploySh.indexOf("    # (3) SPA fallback:");
  await writeFile(join(dir, "answers"), `${answers.join("\n")}\n`);
  await writeFile(join(dir, "count"), "0");
  const script = [
    "set -euo pipefail",
    "sleep() { :; }",
    // Same contract as curl: the body to the -o file, the code to stdout, 000 when nothing answered.
    // Only canary requests count: a failure also asks for /healthz, to print it.
    "fake_curl() {",
    "  case \"$*\" in */healthz/canary*) ;; *) return 0 ;; esac",
    `  local n rc code body; n=$(( $(cat ${dir}/count) + 1 )); echo "$n" > ${dir}/count`,
    `  read -r rc code body < <(sed -n "\${n}p;\\$p" ${dir}/answers | head -1)`,
    `  [ -z "$body" ] || printf %s "$body" > ${dir}/canary.out`,
    '  printf %s "$code"; return "$rc"',
    "}",
    "CURL=fake_curl; KEY=placeholder",
    deploySh.slice(start, end).replaceAll("/tmp/canary.out", `${dir}/canary.out`),
  ].join("\n");
  const exit = await new Promise<number | null>((resolve, reject) => {
    const child = spawn("bash", ["-c", script], { stdio: "ignore" });
    child.on("error", reject);
    child.on("close", resolve);
  });
  return { exit, requests: Number(await readFile(join(dir, "count"), "utf8")) };
}

const OK = '0 200 {"status":"ok","slug":"demo"}';

// 7: connection refused. 52: the hub closed the connection without an answer.
test("a refused and a dropped connection are asked again", async (t) => {
  t.check(await runCanary(t, ["7 000", "52 000", OK]), { exit: 0, requests: 3 });
});

test("a hub that answers with a failure is believed at once", async (t) => {
  t.check(await runCanary(t, ['0 503 {"status":"canary-failed","slug":"demo"}', OK]), { exit: 1, requests: 1 });
});

// A timeout already cost up to 30 s, and the box did not start in it.
test("a timeout is final", async (t) => {
  t.check(await runCanary(t, ["28 000", OK]), { exit: 1, requests: 1 });
});

// curl reports the code as soon as the headers arrive, and the body can be whole
// before the connection is. Neither answer below ended properly.
test("a 200 with a readable body does not pass when curl failed", async (t) => {
  t.check(await runCanary(t, ['28 200 {"status":"ok","slug":"demo"}', OK]), { exit: 1, requests: 1 });
  t.check(await runCanary(t, ['28 200 {"status":"no-boxes"}', OK]), { exit: 1, requests: 1 });
});
