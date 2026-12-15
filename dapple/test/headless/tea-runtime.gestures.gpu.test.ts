// Wheel and pinch lines in a headless run (plan:dapple-wheel-and-pinch,
// B1/B2): an aimed gesture uses its target's center without moving the
// scripted pointer; a gesture the sketch does not declare fails the run
// before any tick; transcript lines name the message `update` received.
import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { parseTeaInputs } from "../../src/headless/tea-inputs.js";
import type { Msg, UpdateTools, DrawTools } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

function sketch(seen: string[], accepts: object): ReturnType<typeof toTeaModule> {
  return toTeaModule({
    size: { width: 100, height: 100 },
    accepts: { time: "always", pointer: ["hover"], ...accepts },
    init: () => 0,
    update: (...[model, msg, u]: [number, Msg, UpdateTools]): number => {
      if (msg.type === "pointer" && msg.phase === "move") seen.push(`move ${msg.x},${msg.y}`);
      if (msg.type === "wheel") seen.push(`wheel ${msg.x},${msg.y} ${msg.dy} ${msg.targets.join("/")}`);
      if (msg.type === "pinch") {
        u.handled("zoom");
        seen.push(`pinch ${msg.x},${msg.y} ${msg.scale} ${msg.targets.join("/")}`);
        return model + 1;
      }
      return model;
    },
    draw: (d: DrawTools) => d.rect(30, 30, 20, 20, { fill: "#000", name: "park" }),
  });
}

test("an aimed pinch is at its target and leaves the scripted pointer where it was", async () => {
  const seen: string[] = [];
  const module = sketch(seen, { wheel: true, pinch: true });
  const inputs = parseTeaInputs([
    { tick: 1, type: "mousemove", x: 10, y: 10 },
    { tick: 1, type: "pinch", target: "park", scale: 1.25 },
    { tick: 1, type: "wheel", x: 70, y: 80, dy: 120 },
    { tick: 1, type: "mousemove" },
  ], module.params);
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, ticks: 3, inputs }));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(seen, ["move 10,10", "pinch 40,40 1.25 park", "wheel 70,80 120 ", "move 10,10"]);
  const transcript = readTranscript(dir);
  assert.match(transcript, /pinch \(40,40\) ×1\.25 on park → zoom/u);
  assert.match(transcript, /wheel \(70,80\) dy 120 → \(unhandled\)/u);
});

test("a gesture the figure does not declare fails the run, naming the export", async () => {
  const module = sketch([], { wheel: true });
  const inputs = parseTeaInputs([{ tick: 2, type: "pinch", x: 5, y: 5, scale: 2 }], module.params);
  await assert.rejects(teaRun(teaRunOptions(module, { outDir: tmpDir(), ticks: 3, inputs })), /pinch at tick 2 is not allowed by accepts/u);
  const bare = sketch([], {});
  await assert.rejects(teaRun(teaRunOptions(bare, { outDir: tmpDir(), ticks: 3, inputs })), /pinch at tick 2 is not allowed by accepts/u);
});
