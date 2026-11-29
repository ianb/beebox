// # readBoxMemory
//
// Reads the box's cgroup memory from a fake cgroup tree: the tightest of the
// box's own limit and its ancestors' decides, and no numeric limit (or no
// /proc/self/cgroup) is "unguarded".

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readBoxMemory } from "../../../../src/cli/commands/figure/box-memory.js";

const MB = 1024 * 1024;

async function cgroup(at: { root: string; rel: string }, files: Record<string, string>): Promise<void> {
  const dir = path.join(at.root, at.rel);
  await fs.mkdir(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) await fs.writeFile(path.join(dir, name), text);
}

async function fake(): Promise<{ root: string; proc: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-cgroup-"));
  const proc = path.join(root, "self-cgroup");
  await fs.writeFile(proc, "0::/boxes.slice/box-a.service\n");
  return { root, proc };
}

void test("The tightest limit among the box and its ancestors decides; events are summed", async (t) => {
  const { root, proc } = await fake();
  t.teardown(() => fs.rm(root, { recursive: true, force: true }));
  await cgroup({ root, rel: "boxes.slice/box-a.service" }, { "memory.current": String(500 * MB), "memory.high": String(2048 * MB), "memory.events": "low 0\nhigh 2\nmax 0\n" });
  await cgroup({ root, rel: "boxes.slice" }, { "memory.current": String(2600 * MB), "memory.high": String(2800 * MB), "memory.events": "high 3\n" });
  await cgroup({ root, rel: "" }, { "memory.current": String(3000 * MB), "memory.high": "max" });
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: proc }), { current: 2600 * MB, high: 2800 * MB, highEvents: 5, limitName: "boxes.slice" });
});

void test("No numeric memory.high, or no cgroup file, is unguarded", async (t) => {
  const { root, proc } = await fake();
  t.teardown(() => fs.rm(root, { recursive: true, force: true }));
  await cgroup({ root, rel: "boxes.slice/box-a.service" }, { "memory.current": "1", "memory.high": "max" });
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: proc }), "unguarded");
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: path.join(root, "absent") }), "unguarded");
});
