// # A deploy finishes the migrations that need an agent
//
// `deploy/server-bin/bbx-update-boxes` runs on the server after a deploy. These
// examples run the real helper on made-up boxes, with stand-ins for `sudo`,
// `timeout` and the box's engine.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const RUN = "node_modules/beebox/dist/cli.mjs engine migrate --sweep --repair --json";

/** Each box's `pending` list, or null for an engine that cannot answer. */
type Boxes = Record<string, string[] | null>;

async function updateBoxes(t: Test, { boxes, args, failing }: { boxes: Boxes; args: string[]; failing?: string }): Promise<{ exit: number | null; runs: string[]; output: string }> {
  const dir = await mkdtemp(join(tmpdir(), "update-boxes-"));
  t.teardown(() => rm(dir, { recursive: true }));
  for (const [slug, pending] of Object.entries(boxes)) {
    await mkdir(join(dir, "boxes", slug, "box/.git"), { recursive: true });
    if (pending !== null) await writeFile(join(dir, `bbx-${slug}.status`), JSON.stringify({ status: "status", pending }));
  }
  // `sudo -u <owner> -H bash -lc <script> ...` runs the script as this user, without
  // the login shell's PATH; `timeout` drops its own arguments; `node` is the box's engine.
  const commands = {
    sudo: "export OWNER=\"$2\"; shift 5; exec bash -c \"$@\"",
    timeout: "while [[ \"$1\" != node ]]; do shift; done; exec \"$@\"",
    node: `if [[ "$*" == *--status* ]]; then exec cat "${dir}/$OWNER.status"; fi
echo "$OWNER $(basename "$(dirname "$PWD")") $*" >> "${dir}/runs"
[[ "$OWNER" != "bbx-${failing ?? ""}" ]]`,
  };
  for (const [name, body] of Object.entries(commands)) {
    await writeFile(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
    await chmod(join(dir, name), 0o755);
  }
  await writeFile(join(dir, "runs"), "");
  let output = "";
  const exit = await new Promise<number | null>((done, reject) => {
    const child = spawn(resolve("deploy/server-bin/bbx-update-boxes"), args, {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}`, BBX_BOXES_DIR: join(dir, "boxes") }, stdio: ["ignore", "pipe", "pipe"],
    });
    const collect = (chunk: Buffer) => { output += chunk.toString(); };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", reject);
    child.on("close", done);
  });
  const runs = (await readFile(join(dir, "runs"), "utf8")).split("\n").filter((line) => line !== "");
  return { exit, runs: runs.map((line) => line.trim()), output: output.replaceAll(join(dir, "boxes"), "") };
}

void test("only a box with something pending is run, and --yield is passed on", async (t) => {
  const boxes = { birch: ["view-trust"], cedar: [], maple: ["view-trust"] };
  const result = await updateBoxes(t, { boxes, args: ["--yield"] });
  // This machine has no /etc/beebox/box.env, and the shell says so.
  const output = result.output.split("\n").filter((line) => !line.includes("box.env")).join("\n");
  t.check({ ...result, output }, {
    exit: 0,
    runs: [`bbx-birch birch ${RUN} --yield`, `bbx-maple maple ${RUN} --yield`],
    output: "  /birch/box: migration pending; running it now...\n  /maple/box: migration pending; running it now...\n",
  });
  t.check((await updateBoxes(t, { boxes, args: [] })).runs, [`bbx-birch birch ${RUN}`, `bbx-maple maple ${RUN}`]);
});

void test("a box that fails or cannot answer is named, and the next box still runs", async (t) => {
  const result = await updateBoxes(t, { boxes: { birch: null, cedar: ["view-trust"], maple: ["view-trust"] }, args: ["--yield"], failing: "cedar" });
  t.check({ exit: result.exit, runs: result.runs }, { exit: 0, runs: [`bbx-cedar cedar ${RUN} --yield`, `bbx-maple maple ${RUN} --yield`] });
  t.check(result.output.split("\n").filter((line) => /retries|did not finish/.test(line)).toSorted(), [
    "  /birch/box: engine could not report migration status; the hourly box-convergence pass retries",
    "  /cedar/box: migration did not finish; if the box has a question about it, it waits for the answer",
  ]);
});
