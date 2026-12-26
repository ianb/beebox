// # Re-running add-box.sh on a box that exists
//
// The first run points the box's `origin` at an ssh alias that only the box's
// owner has. The script promises that a re-run is safe, but it pulled as root,
// which cannot resolve the alias (issue 2026-10-28).
//
// The real script runs here. `ssh` is a stub that runs the server part on this
// machine with the box homes moved to a temporary directory, and the commands
// that need root are stubs. `git` logs its call and the account it ran as. The
// run ends at `bbx engine init`, which fails on purpose: later steps are not
// part of the claim.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { execFile } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const stubs = {
  // `ssh <opts> <target> bash -s` runs the script on stdin; `ssh ... <command>` runs the command.
  ssh: `#!/usr/bin/env bash
if [[ "\${@: -1}" == "-s" ]]; then sed "s#/var/lib/beebox#$BBX_TEST_HOMES#g" | bash; else bash -c "\${@: -1}"; fi
`,
  // `su - <user> -c <command>` runs the command here, naming the account.
  su: "#!/usr/bin/env bash\nexport BBX_TEST_AS=\"$2\"\nexec bash -c \"$4\"\n",
  git: `#!/usr/bin/env bash
case "$*" in
  *"remote get-url origin") echo "$BBX_TEST_ORIGIN" ;;
  *pull*) echo "pull as=\${BBX_TEST_AS:-root}" >> "$BBX_TEST_LOG" ;;
esac
`,
  bbx: "#!/usr/bin/env bash\n[[ \"$*\" != \"engine init .\" ]]\n",
  ...Object.fromEntries(["id", "install", "chown"].map((name) => [name, "#!/usr/bin/env bash\nexit 0\n"])),
};

/** Run the script for box `demo`, whose `origin` is `origin`: the pulls it made, and what it printed. */
async function rerun(origin: string, args: string[]) {
  const root = await mkdtemp(join(tmpdir(), "bbx-add-box-"));
  try {
    const bin = join(root, "bin");
    const deploy = join(root, "deploy");
    const homes = join(root, "homes");
    const log = join(root, "calls.log");
    await mkdir(bin);
    await mkdir(join(homes, "demo", "box"), { recursive: true });
    await mkdir(deploy);
    for (const name of ["add-box.sh", "deploy-target.sh"]) await cp(join("deploy", name), join(deploy, name));
    await writeFile(join(deploy, "target.env"), "BBX_DEPLOY_HOST=server.invalid\n");
    await writeFile(log, "");
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(join(bin, name), body);
      await chmod(join(bin, name), 0o755);
    }
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}`, BBX_TEST_HOMES: homes, BBX_TEST_LOG: log, BBX_TEST_ORIGIN: origin };
    const stdout = await execFileAsync("bash", [join(deploy, "add-box.sh"), "someone/demo", "demo", ...args], { env }).then(
      (done) => done.stdout,
      (error: { stdout?: string }) => error.stdout ?? "",
    );
    return { pulls: (await readFile(log, "utf8")).split("\n").filter(Boolean), stdout };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

void test("a box whose origin is its own ssh alias is pulled by its owner", async (t) => {
  const run = await rerun("git@github.com-box-demo:someone/demo.git", []);
  t.check(run.pulls, ["pull as=bbx-demo"]);
  // It got past the pull, to the step this test stops at.
  t.check(run.stdout, any(String).includes("bbx engine init FAILED"));
});

// A first run that stopped before the ssh alias step left the plain origin, and
// the box has no key: only root, with the operator's forwarded agent, can pull.
void test("a box with the plain origin is still pulled by root", async (t) => {
  t.check((await rerun("git@github.com:someone/demo.git", [])).pulls, ["pull as=root"]);
});

void test("the dry run says who pulls and that the Claude token is granted", async (t) => {
  const run = await rerun("git@github.com-box-demo:someone/demo.git", ["--dry-run"]);
  t.check(run.pulls, []);
  t.check(run.stdout, any(String).includes("(or pull as bbx-demo, if it exists)"));
  t.check(run.stdout, any(String).includes("grant claude-oauth-token"));
});
