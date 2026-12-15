import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { Msg } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

test("mouse and key inputs reach update as msgs in script order, with their coordinates and keys", async () => {
  const logged: string[] = [];
  const module = toTeaModule({
    accepts: { time: "always", pointer: ["drag", "hover"], keys: ["a"] },
    size: { width: 20, height: 20 },
    init: () => ({}),
    update: (model: object, msg: Msg): object => {
      const line = msg.type === "key" ? `key ${msg.phase}(${msg.key})` : msg.type === "pointer" ? `pointer ${msg.phase}(${"x" in msg ? msg.x : ""},${"y" in msg ? msg.y : ""})` : undefined;
      if (line !== undefined) logged.push(line);
      return model;
    },
    draw: () => null,
  });
  const dir = tmpDir();
  const result = await teaRun(
    teaRunOptions(module, {
      outDir: dir,
      ticks: 1,
      inputs: [
        { tick: 0, type: "mousedown", x: 5, y: 5 },
        { tick: 0, type: "mousemove", x: 8, y: 9 },
        { tick: 0, type: "mouseup", x: 8, y: 9 },
        { tick: 0, type: "mousemove", x: 1, y: 2 },
        { tick: 0, type: "keydown", key: "a" },
        { tick: 0, type: "keyup", key: "a" },
        { tick: 0, type: "mouseleave" },
      ],
    }),
  );
  assert.deepEqual(result.warnLines, []);
  assert.deepEqual(logged, ["pointer down(5,5)", "pointer move(8,9)", "pointer up(8,9)", "pointer move(1,2)", "key down(a)", "key up(a)", "pointer leave(,)"]);
});

test("inputs within one tick are logged in file order", async () => {
  const module = toTeaModule({
    accepts: { time: "always", pointer: ["drag"] },
    size: { width: 20, height: 20 },
    init: () => ({}),
    update: (model: object, msg: Msg) => {
      if (msg.type === "pointer" && msg.phase === "down") console.log("down");
      if (msg.type === "pointer" && msg.phase === "move") console.log(`move ${msg.x}`);
      return model;
    },
    draw: () => null,
  });
  const dir = tmpDir();
  await teaRun(
    teaRunOptions(module, {
      outDir: dir,
      ticks: 2,
      inputs: [
        { tick: 0, type: "mousedown", x: 1, y: 1 },
        { tick: 0, type: "mousemove", x: 2, y: 2 },
        { tick: 0, type: "mousemove", x: 3, y: 3 },
      ],
    }),
  );
  const transcript = readTranscript(dir);
  const down = transcript.indexOf("log: down");
  const move2 = transcript.indexOf("log: move 2");
  const move3 = transcript.indexOf("log: move 3");
  assert.ok(down !== -1 && move2 > down && move3 > move2, "msgs logged in dispatch order");
});

test("each tick carries its time in seconds: tick over the run's tick rate", async () => {
  const times: [number, number][] = [];
  const module = toTeaModule({
    accepts: { time: "always" },
    size: { width: 20, height: 20 },
    init: () => ({}),
    update: (model: object, msg: Msg): object => {
      if (msg.type === "tick") times.push([msg.tick, msg.t]);
      return model;
    },
    draw: () => null,
  });
  await teaRun(teaRunOptions(module, { outDir: tmpDir(), ticks: 4 }));
  assert.deepEqual(times, [[0, 0], [1, 1 / 60], [2, 2 / 60], [3, 3 / 60]]);
  times.length = 0;
  await teaRun(teaRunOptions(module, { outDir: tmpDir(), ticks: 3, tickRate: 30 }));
  assert.deepEqual(times, [[0, 0], [1, 1 / 30], [2, 2 / 30]], "a run at 30 ticks per second advances twice as far per tick");
});
