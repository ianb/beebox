// Wheel and pinch lines in a headless run (plan:canvas-loop-wheel-and-pinch,
// B1/B2): an aimed gesture uses its target's center without moving the
// scripted pointer; a gesture the sketch does not declare fails the run
// before any frame; transcript lines name the message `update` received.
import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { parseTeaEvents } from "../../src/headless/tea-events.js";
import type { Msg, Util, View } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

function sketch(seen: string[], gestures: unknown): ReturnType<typeof toTeaModule> {
  return toTeaModule({
    canvas: { width: 100, height: 100 },
    ...(gestures === undefined ? {} : { gestures }),
    init: () => 0,
    update: (...[model, msg, u]: [number, Msg, Util]): number => {
      if (msg.type === "pointer" && msg.phase === "move") seen.push(`move ${msg.x},${msg.y}`);
      if (msg.type === "wheel") seen.push(`wheel ${msg.x},${msg.y} ${msg.dy} ${msg.targets.join("/")}`);
      if (msg.type === "pinch") {
        u.handled("zoom");
        seen.push(`pinch ${msg.x},${msg.y} ${msg.scale} ${msg.targets.join("/")}`);
        return model + 1;
      }
      return model;
    },
    draw: (v: View) => v.rect(30, 30, 20, 20, { fill: "#000", name: "park" }),
  });
}

test("an aimed pinch is at its target and leaves the scripted pointer where it was", async () => {
  const seen: string[] = [];
  const module = sketch(seen, { use: ["wheel", "pinch"] });
  const events = parseTeaEvents([
    { frame: 1, type: "mousemove", x: 10, y: 10 },
    { frame: 1, type: "pinch", target: "park", scale: 1.25 },
    { frame: 1, type: "wheel", x: 70, y: 80, dy: 120 },
    { frame: 1, type: "mousemove" },
  ], module.params);
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, frames: 3, events }));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(seen, ["move 10,10", "pinch 40,40 1.25 park", "wheel 70,80 120 ", "move 10,10"]);
  const transcript = readTranscript(dir);
  assert.match(transcript, /pinch \(40,40\) ×1\.25 on park → zoom/u);
  assert.match(transcript, /wheel \(70,80\) dy 120 → \(unhandled\)/u);
});

test("a gesture the sketch does not declare fails the run, naming the export", async () => {
  const module = sketch([], { use: ["wheel"] });
  const events = parseTeaEvents([{ frame: 2, type: "pinch", x: 5, y: 5, scale: 2 }], module.params);
  await assert.rejects(teaRun(teaRunOptions(module, { outDir: tmpDir(), frames: 3, events })), /pinch at frame 2: the sketch's gestures do not include it .*add "pinch" to export const gestures/u);
  const bare = sketch([], undefined);
  await assert.rejects(teaRun(teaRunOptions(bare, { outDir: tmpDir(), frames: 3, events })), /the sketch exports no gestures/u);
});
