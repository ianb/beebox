import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { toTeaModule } from "../src/headless/tea-load.js";
import type { DrawTools } from "../src/core/tea.js";
import { parseTeaScript, runToday } from "../src/headless/inputs-file.js";
import { teaRun } from "../src/headless/tea-runtime/runner.js";
import * as orbitTea from "../src/examples/orbit/figure.js";
import { readDirBytes, teaRunOptions, tmpDir } from "./helpers.js";

const eventsJson = fileURLToPath(new URL("../src/examples/orbit/inputs.json", import.meta.url));

test("two TEA runs of the same sketch produce byte-identical output", async () => {
  const module = toTeaModule(orbitTea);
  const script = parseTeaScript(JSON.parse(readFileSync(eventsJson, "utf8")), module.params);
  const { inputs } = script;
  const today = runToday({ date: undefined, recorded: script.today });
  const dirA = tmpDir();
  const dirB = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: dirA, ticks: 120, inputs, today }));
  await teaRun(teaRunOptions(module, { outDir: dirB, ticks: 120, inputs, today }));

  const a = readDirBytes(dirA);
  const b = readDirBytes(dirB);
  assert.deepEqual([...a.keys()], [...b.keys()], "same set of output files");
  assert.ok(a.size > 1, "produced ticks plus a transcript");
  for (const [name, bytesA] of a) {
    const bytesB = b.get(name);
    assert.ok(bytesB !== undefined, `${name} exists in both runs`);
    assert.equal(Buffer.compare(bytesA, bytesB), 0, `${name} is byte-identical`);
  }
});

test("a run that calls u.handled() is still byte-identical across two runs", async () => {
  const module = {
    accepts: { time: "always", pointer: ["down", "hover"] },
    size: undefined,
    init: () => ({ n: 0 }),
    // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
    update: (model: { n: number }, msg: { type: string; phase?: string }, u: { handled: (name: string) => void }) => {
      if (msg.type === "pointer" && msg.phase === "down") {
        u.handled("tap");
        return { n: model.n + 1 };
      }
      return model;
    },
    draw: () => null,
  };
  const inputs = [
    { tick: 0, type: "mousedown", x: 10, y: 10 },
    { tick: 1, type: "mousemove", x: 20, y: 20 },
  ] as const;
  const dirA = tmpDir();
  const dirB = tmpDir();
  await teaRun(teaRunOptions(toTeaModule(module), { outDir: dirA, ticks: 4, inputs: [...inputs] }));
  await teaRun(teaRunOptions(toTeaModule(module), { outDir: dirB, ticks: 4, inputs: [...inputs] }));
  const a = readDirBytes(dirA);
  const b = readDirBytes(dirB);
  assert.deepEqual([...a.keys()], [...b.keys()], "same output files");
  for (const [name, bytesA] of a) {
    assert.equal(Buffer.compare(bytesA, b.get(name) ?? Buffer.alloc(0)), 0, `${name} is byte-identical`);
  }
});

test("param changes are logged and selection hit-tests land on moving planets", async () => {
  const module = toTeaModule(orbitTea);
  const script = parseTeaScript(JSON.parse(readFileSync(eventsJson, "utf8")), module.params);
  const { inputs } = script;
  const today = runToday({ date: undefined, recorded: script.today });
  const dir = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: dir, ticks: 120, inputs, today }));
  const transcript = readFileSync(`${dir}/transcript.md`, "utf8");
  assert.ok(transcript.includes("**[tick 70]** param: speed-scale → 2.5"), "param change auto-logged");
  assert.match(transcript, /\*\*\[tick 30\]\*\* pointer down \(\d+,\d+\) on planet-Venus → select Venus/u, "click hit a moving planet");
  assert.match(transcript, /\*\*\[tick 100\]\*\* pointer down \(\d+,\d+\) on planet-Earth → select Earth/u, "click hit under a changed speed-scale");
});

test("a different seed changes the output", async () => {
  const module = toTeaModule({
    accepts: { seed: true },
    size: { width: 60, height: 20 },
    init: (u: { random: (min: number, max: number) => number }) => ({ x: u.random(5, 55) }),
    draw: (d: DrawTools, model: { x: number }) => {
      return [
        d.background("#000000"),
        d.circle(model.x, 10, 4, { fill: "#ffffff" }),
      ];
    },
  });
  const dir42 = tmpDir();
  const dir7 = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: dir42, seed: 42 }));
  await teaRun(teaRunOptions(module, { outDir: dir7, seed: 7 }));
  const first = readDirBytes(dir42).get("input-0000.png");
  const second = readDirBytes(dir7).get("input-0000.png");
  assert.ok(first !== undefined && second !== undefined, "both runs captured input 0");
  assert.notEqual(Buffer.compare(first, second), 0, "seed changes the seeded start position");
});
