// `cli perf --trace`'s JavaScript time by function, from a trace's CPU profile chunks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cpuProfile } from "../../../src/headless/perf/cpu-profile.js";

const node = (...[id, name, parent]: [number, string, number?]): object => ({ id, callFrame: { functionName: name }, ...(parent === undefined ? {} : { parent }) });

test("self time is the top of the stack, total counts a recursive function once, idle is left out", () => {
  const events = [
    // Nodes in one chunk, samples in the next: one profile across chunks.
    { name: "ProfileChunk", pid: 1, id: "0x1", args: { data: { cpuProfile: { nodes: [node(1, "(root)"), node(2, "loop", 1), node(3, "walk", 2), node(4, "walk", 3), node(5, "(idle)", 1)] } } } },
    { name: "ProfileChunk", pid: 1, id: "0x1", args: { data: { cpuProfile: { samples: [4, 3, 2, 5] }, timeDeltas: [2000, 1000, 1000, 5000] } } },
    { name: "TracingStartedInBrowser", pid: 1 },
  ];
  const cpu = cpuProfile(events, 10);
  assert.equal(cpu.ms, 4);
  assert.deepEqual(cpu.self, [{ name: "walk", ms: 3 }, { name: "loop", ms: 1 }]);
  assert.deepEqual(cpu.total, [{ name: "loop", ms: 4 }, { name: "walk", ms: 3 }]);
});

test("two functions with one name are listed apart, each with its line and column", () => {
  const at = (...[id, line, parent]: [number, number, number]): object => ({ id, parent, callFrame: { functionName: "place", url: "page", lineNumber: line, columnNumber: 4 } });
  const events = [{ name: "ProfileChunk", pid: 1, id: "0x1", args: { data: { cpuProfile: { nodes: [node(1, "(root)"), at(2, 9, 1), at(3, 99, 1)], samples: [2, 3, 3] }, timeDeltas: [1000, 1000, 1000] } } }];
  assert.deepEqual(cpuProfile(events, 10).self, [{ name: "place (page:100:5)", ms: 2 }, { name: "place (page:10:5)", ms: 1 }]);
});
