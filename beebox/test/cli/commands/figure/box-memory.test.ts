// # readBoxMemory
//
// Reads the box's cgroup memory from a fake cgroup tree (use less reclaimable cache, and memory stall): the tightest of the
// box's own limit and its ancestors' decides, and no numeric limit (or no
// /proc/self/cgroup) is "unguarded".

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { any } from "@ianbicking/tap-check/check";
import { readBoxMemory } from "../../../../src/cli/commands/figure/box-memory.js";
import { admissionRefusal } from "../../../../src/cli/commands/figure/run-job.js";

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

const PSI = (full: number): string => `some avg10=${full.toFixed(2)} avg60=0.00 avg300=0.00 total=1\nfull avg10=${full.toFixed(2)} avg60=0.00 avg300=0.00 total=1\n`;

void test("The tightest limit among the box and its ancestors decides, counting use without reclaimable cache", async (t) => {
  const { root, proc } = await fake();
  t.teardown(() => fs.rm(root, { recursive: true, force: true }));
  await cgroup({ root, rel: "boxes.slice/box-a.service" }, { "memory.current": String(1400 * MB), "memory.high": String(2048 * MB), "memory.stat": `anon ${String(480 * MB)}\ninactive_file ${String(270 * MB)}\nactive_file ${String(210 * MB)}\nslab_reclaimable ${String(410 * MB)}\n`, "memory.pressure": PSI(1.5) });
  // The slice's 2600 MB is 900 MB of cache: 1700 MB in use, 1100 MB of headroom, more than the box's 1328.
  await cgroup({ root, rel: "boxes.slice" }, { "memory.current": String(2600 * MB), "memory.high": String(2800 * MB), "memory.stat": `inactive_file ${String(400 * MB)}\nslab_reclaimable ${String(500 * MB)}\n`, "memory.pressure": PSI(40) });
  await cgroup({ root, rel: "" }, { "memory.current": String(3000 * MB), "memory.high": "max" });
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: proc }), { used: 1700 * MB, high: 2800 * MB, stall: 1.5, limitName: "boxes.slice" });
});

void test("Without memory.stat or memory.pressure, all of memory.current is in use and there is no stall", async (t) => {
  const { root, proc } = await fake();
  t.teardown(() => fs.rm(root, { recursive: true, force: true }));
  await cgroup({ root, rel: "boxes.slice/box-a.service" }, { "memory.current": String(900 * MB), "memory.high": String(2048 * MB) });
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: proc }), { used: 900 * MB, high: 2048 * MB, stall: 0, limitName: "box-a.service" });
});

void test("No numeric memory.high, or no cgroup file, is unguarded", async (t) => {
  const { root, proc } = await fake();
  t.teardown(() => fs.rm(root, { recursive: true, force: true }));
  await cgroup({ root, rel: "boxes.slice/box-a.service" }, { "memory.current": "1", "memory.high": "max" });
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: proc }), "unguarded");
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: path.join(root, "absent") }), "unguarded");
});

void test("A numeric memory.high with an unreadable memory.current is unreadable, not unguarded", async (t) => {
  const { root, proc } = await fake();
  t.teardown(() => fs.rm(root, { recursive: true, force: true }));
  await cgroup({ root, rel: "boxes.slice/box-a.service" }, { "memory.high": String(2048 * MB) });
  t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: proc }), { unreadable: any(String).includes("memory.current") });
});

void test("A memory.high, memory.stat or memory.pressure that exists but cannot be read is unreadable, not unguarded", async (t) => {
  for (const name of ["memory.high", "memory.stat", "memory.pressure"]) {
    const { root, proc } = await fake();
    t.teardown(() => fs.rm(root, { recursive: true, force: true }));
    await cgroup({ root, rel: "boxes.slice/box-a.service" }, Object.fromEntries(Object.entries({ "memory.current": "1", "memory.high": String(2048 * MB) }).filter(([k]) => k !== name)));
    // A directory where the file should be: reading it fails with EISDIR, not ENOENT.
    await fs.mkdir(path.join(root, "boxes.slice/box-a.service", name), { recursive: true });
    t.check(readBoxMemory({ cgroupRoot: root, procCgroupFile: proc }), { unreadable: any(String).includes(name) });
  }
});

void test("Admission counts cache out and refuses a stalled box", async (t) => {
  // memory.current 1800 of 2048 MB, of which 600 MB is cache: 848 MB of room, enough to start.
  t.check(admissionRefusal(undefined, { used: 1200 * MB, high: 2048 * MB, stall: 0, limitName: "box-a.service" }), null);
  t.check(admissionRefusal(undefined, { used: 1800 * MB, high: 2048 * MB, stall: 0, limitName: "boxes.slice" }), any(String).includes("all boxes together using 1.76 of 2.00 GB, not counting cache"));
  t.check(admissionRefusal(undefined, { used: 500 * MB, high: 2048 * MB, stall: 30, limitName: "box-a.service" }), any(String).includes("waiting on memory 30% of the time"));
});
