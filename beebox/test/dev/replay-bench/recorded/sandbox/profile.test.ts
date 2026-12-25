// The sandbox a recorded run lives in. A recorded case holds a person's private
// box, so the profile is tested by the kernel: real commands run in it, against
// a made-up home directory.

import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { test, type Test } from "tap";
import { sandboxProfile, type SandboxPaths } from "../../../../../src/dev/replay-bench/recorded/sandbox/profile.js";
import { startAllowListProxy } from "../../../../../src/dev/replay-bench/recorded/sandbox/proxy.js";

interface Fixture {
  paths: SandboxPaths;
  /** Run a shell command in the sandbox: what it printed, or `refused` when it failed. */
  run: (command: string) => Promise<string>;
}

async function makeFixture(t: Test, { proxyPort }: { proxyPort: number }): Promise<Fixture> {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "sandbox-test-")));
  t.teardown(() => fs.rm(root, { recursive: true }));
  const paths = {
    home: path.join(root, "home"), runDir: path.join(root, "run"), engineRoot: path.join(root, "home/src/engine"),
    nodeRoot: path.resolve(process.execPath, "../.."), claudeTemp: path.join(root, "claude-temp"),
  };
  for (const file of ["home/src/engine/main.ts", "home/src/private/queue.md", "home/src/boxes/hearth/note.md", "home/.ssh/id", "home/notes.md", "run/case.json", "claude-temp/other-session/log"]) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), "contents");
  }
  await fs.symlink(path.join(root, "home/src/private"), path.join(paths.engineRoot, "private-issues"));
  const profile = sandboxProfile(paths, { proxyPort });
  const run = (command: string): Promise<string> => new Promise((resolve) => {
    execFile("/usr/bin/sandbox-exec", ["-p", profile, "/bin/sh", "-c", command], { cwd: paths.runDir, env: { PATH: "/usr/bin:/bin" } }, (error, stdout) => {
      resolve(error === null ? stdout.trim() : "refused");
    });
  });
  return { paths, run };
}

const skip = process.platform === "darwin" ? false : "sandbox-exec is a macOS program";

void test("a run reads its case and the engine, and nothing else of the person's", { skip }, async (t) => {
  const { paths: { home, engineRoot, runDir, claudeTemp }, run } = await makeFixture(t, { proxyPort: 9 });
  t.check(await run(`cat ${runDir}/case.json ${engineRoot}/main.ts`), "contentscontents");
  const denied = [`${home}/src/boxes/hearth/note.md`, `${home}/.ssh/id`, `${home}/notes.md`, `${claudeTemp}/other-session/log`,
    // The engine's checkout links to the private queue. The link opens nothing.
    `${engineRoot}/private-issues/queue.md`];
  for (const file of denied) t.check({ file, result: await run(`cat ${file}`) }, { file, result: "refused" });
  t.check(await run(`ls ${home}`), "refused");
});

void test("a run writes only in its own directory", { skip }, async (t) => {
  const { paths: { home, engineRoot }, run } = await makeFixture(t, { proxyPort: 9 });
  t.check(await run("echo mine > made && cat made"), "mine");
  for (const file of [`${home}/made`, `${engineRoot}/made`, "/private/tmp/replay-bench-made"]) t.check({ file, result: await run(`echo x > ${file}`) }, { file, result: "refused" });
});

// Any of these would let another process act for the run, outside the sandbox.
// Outside the sandbox `security show-keychain-info` succeeds; it names no item.
void test("a run cannot ask macOS to act for it", { skip }, async (t) => {
  const { run } = await makeFixture(t, { proxyPort: 9 });
  t.check(await run("osascript -e 'tell application \"System Events\" to get name of first process'"), "refused");
  t.check(await run("launchctl submit -l replay-bench-test -- /usr/bin/true"), "refused");
  t.check(await run("security show-keychain-info"), "refused");
});

void test("a host off the list is refused at the proxy, and there is no way around it", { skip }, async (t) => {
  const proxy = await startAllowListProxy(["api.anthropic.com"]);
  t.teardown(() => proxy.close());
  const { run } = await makeFixture(t, { proxyPort: proxy.port });
  const through = `curl -sS -m 5 -x http://127.0.0.1:${String(proxy.port)}`;
  t.check(await run(`${through} https://example.com`), "refused");
  // The name alone is not enough: the port is part of the rule.
  t.check(await run(`${through} https://api.anthropic.com:8443`), "refused");
  t.check(await run("curl -sS -m 5 https://93.184.215.14"), "refused");
  t.check(proxy.refused, ["example.com:443", "api.anthropic.com:8443"]);
});

void test("a run directory inside a private place is an error, not a hole", (t) => {
  const paths = { home: "/Users/me", engineRoot: "/Users/me/src/engine", nodeRoot: "/opt/node", claudeTemp: "/private/tmp/claude-1" };
  const refusal = (runDir: string, message: string): void => {
    t.checkThrows(() => sandboxProfile({ ...paths, runDir }, { proxyPort: 9 }), `SandboxPathError: ${message}`);
  };
  refusal("/Users/me/src/replay-data/run", "A sandbox path cannot be the run's directory: /Users/me/src/replay-data/run");
  refusal("/Users/me", "A sandbox path cannot be the run's directory: /Users/me");
  // A quote would end the string and let the rest of the path write rules.
  refusal('/tmp/a")(allow default)', 'A sandbox path holds a quote, a backslash or a line break: /tmp/a")(allow default)');
  t.end();
});
