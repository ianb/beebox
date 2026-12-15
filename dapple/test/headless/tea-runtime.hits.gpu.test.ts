// Pointer targets in a headless run (plan:dapple-layout-text-hits.subplan,
// chunk B2): a message at tick N is hit-tested against the scene tick N−1
// drew, since tick N's inputs dispatch before tick N's draw. Tick 0 sees
// the initial drawing. The transcript names what each click landed on. An
// entry with a `target` aims at the named drawing's center (chunk B3), and a
// bad aim stops the run. The scale example (B5) runs its own inputs file plus
// one click in empty space, which examples:check would fail as unhandled.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { transcriptFailure } from "../../src/headless/examples-check.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { Msg, DrawTools } from "../../src/core/tea.js";
import { parseTeaScript, runToday } from "../../src/headless/inputs-file.js";
import * as scaleTea from "../../src/examples/scale/figure.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

interface Model {
  readonly tick: number;
  readonly clicks: number;
}

test("targets come from the scene of tick N−1: initial at tick 0, and the same for every input of one tick", async () => {
  const seen: string[][] = [];
  const module = toTeaModule({
    accepts: { time: "always", pointer: ["down", "hover"] },
    size: { width: 20, height: 20 },
    init: (): Model => ({ tick: -1, clicks: 0 }),
    update: (model: Model, msg: Msg): Model => {
      if (msg.type === "tick") return { ...model, tick: msg.tick };
      if (msg.type === "pointer" && msg.phase === "down") {
        seen.push([...msg.targets]);
        assert.equal(msg.target, msg.targets[0]);
        return { ...model, clicks: model.clicks + 1 };
      }
      return model;
    },
    // One rect over the canvas, inside an `at` named for the whole figure.
    draw: (d: DrawTools, model: Model) => d.group({ name: "figure" }, d.rect(0, 0, 20, 20, { fill: "#000", name: `f${model.tick}c${model.clicks}` })),
  });
  const dir = tmpDir();
  await teaRun(
    teaRunOptions(module, {
      outDir: dir,
      ticks: 6,
      inputs: [
        { tick: 0, type: "mousedown", x: 5, y: 5 },
        { tick: 5, type: "mousedown", x: 5, y: 5 },
        { tick: 5, type: "mousedown", x: 6, y: 6 },
        { tick: 5, type: "mousedown", x: 30, y: 30 },
      ],
    }),
  );
  assert.deepEqual(seen, [["f-1c0", "figure"], ["f4c1", "figure"], ["f4c1", "figure"], []]);
  const transcript = readTranscript(dir);
  assert.match(transcript, /pointer down \(5,5\) on f4c1 in figure/);
  assert.match(transcript, /pointer down \(30,30\)(?! on)/);
});

test("a target entry clicks the named drawing's center; a later move keeps the point; a bad aim stops the run", async () => {
  const seen: string[] = [];
  const module = toTeaModule({
    accepts: { time: "always", pointer: ["down", "hover"] },
    size: { width: 100, height: 60 },
    init: () => ({}),
    update: (model: object, msg: Msg): object => {
      if (msg.type === "pointer" && (msg.phase === "down" || msg.phase === "move")) seen.push(`pointer ${msg.phase} ${msg.x},${msg.y} ${msg.targets.join("/")}`);
      return model;
    },
    draw: (d: DrawTools) => [d.rect(10, 10, 20, 20, { fill: "#000", name: "left" }), d.group({ translate: [60, 10], name: "right" }, d.circle(10, 10, 10, { stroke: "#000", strokeWidth: 2, name: "ring" }))],
  });
  const ok = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: ok, ticks: 3, inputs: [{ tick: 1, type: "mousedown", target: "left" }, { tick: 2, type: "mousemove" }] }));
  assert.deepEqual(seen, ["pointer down 20,20 left", "pointer move 20,20 left"]);
  assert.match(readTranscript(ok), /pointer down \(20,20\) on left/);
  const bad = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: bad, ticks: 3, inputs: [{ tick: 1, type: "mousedown", target: "ring" }] }));
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0] ?? "", /tick 1: mousedown target "ring": its center \(70,20\) lands on no named drawing; aim with x and y/);
});

test("the scale example adds weights by pan name and removes a nested weight", async () => {
  const module = toTeaModule(scaleTea);
  const own = parseTeaScript(JSON.parse(readFileSync(fileURLToPath(new URL("../../src/examples/scale/inputs.json", import.meta.url)), "utf8")), module.params);
  const today = runToday({ date: undefined, recorded: own.today });
  const inputs = [...own.inputs, { tick: 75, type: "mousedown" as const, x: 240, y: 20 }];
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, ticks: 90, inputs, today }));
  assert.deepEqual(result.errors, []);
  const transcript = readTranscript(dir);
  const failure = transcriptFailure("scale", transcript);
  assert.equal(failure?.ok, false);
  assert.match(failure?.detail ?? "", /\[tick 75\].*→ \(unhandled\)/u);
  const lines = transcript.split("\n").filter((l) => l.includes("pointer down")).map((l) => l.replace(/\(\d+,\d+\) /u, ""));
  assert.deepEqual(lines, [
    "**[tick 10]** pointer down on pan-left → add-weight-left",
    "**[tick 20]** pointer down on pan-left → add-weight-left",
    "**[tick 30]** pointer down on pan-right → add-weight-right",
    "**[tick 40]** pointer down on pan-left → add-weight-left",
    "**[tick 60]** pointer down on weight-2 in pan-left → remove-weight",
    "**[tick 75]** pointer down → (unhandled)",
  ]);
});
