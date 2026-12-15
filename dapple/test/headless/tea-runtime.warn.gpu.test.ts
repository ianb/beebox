// `u.warn` and `d.warn`: one warning per key and call line with the sketch's line, counted with its ticks, and no extra tick captures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { Msg } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

interface Warner {
  warn: (key: string, message: string) => void;
}

function sketch(warns: boolean): ReturnType<typeof toTeaModule> {
  return toTeaModule({
    accepts: { time: "always" },
    size: { width: 20, height: 20 },
    init: () => ({ tick: 0 }),
    update: (...[model, msg, u]: [{ tick: number }, Msg, Warner]) => {
      if (warns && msg.type === "tick" && msg.tick >= 3) u.warn("prob-sum", "probabilities sum to more than 1");
      return msg.type === "tick" ? { tick: msg.tick } : model;
    },
    draw: (d: Warner & { background: (c: string) => unknown }, model: { tick: number }) => {
      if (warns && model.tick >= 5 && model.tick < 8) d.warn("too-dark", "the background is nearly black");
      return d.background(model.tick % 2 === 0 ? "#000000" : "#101010");
    },
  });
}

test("a warning raised every tick is one line with its sketch line, a count and a tick span, and forces no capture", async () => {
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(sketch(true), { outDir: dir, ticks: 12 }));
  const quiet = await teaRun(teaRunOptions(sketch(false), { outDir: tmpDir(), ticks: 12 }));
  assert.equal(result.errors.length, 0);
  assert.equal(result.warnLines.length, 2, result.warnLines.join("\n"));
  assert.match(result.warnLines[0] ?? "", /^tick 3: prob-sum: probabilities sum to more than 1 \(at .*warn\.gpu\.test\.ts:\d+:\d+\) \(docs\/draw-basics\.md#other-drawtools-members\)$/u);
  assert.match(result.warnLines[1] ?? "", /^tick 5: too-dark: /u);
  assert.equal(result.warnSummary.length, 2);
  assert.match(result.warnSummary[0] ?? "", /^prob-sum: ticks 3–11, 9 ticks \(at /u);
  assert.match(result.warnSummary[1] ?? "", /^too-dark: ticks 5–7, 3 ticks \(at /u);
  assert.equal(result.imageCount, quiet.imageCount, "a warning forces no tick capture");
  assert.deepEqual(
    result.captures.map((c) => c.tick),
    quiet.captures.map((c) => c.tick),
  );
  assert.ok(readTranscript(dir).includes("warning summary: prob-sum: ticks 3–11, 9 ticks"));
});

test("one helper warning from both update and draw is one line and one count per tick; two calls on one line are one warning", async () => {
  const both = (api: Warner): void => api.warn("same", "raised in a helper");
  const twice = (api: Warner): void => void [api.warn("pair", "first"), api.warn("pair", "second")];
  const module = toTeaModule({
    accepts: { time: "always" },
    size: { width: 20, height: 20 },
    init: () => ({ tick: 0 }),
    update: (...[model, msg, u]: [{ tick: number }, Msg, Warner]) => {
      both(u);
      return msg.type === "tick" ? { tick: msg.tick } : model;
    },
    draw: (d: Warner & { background: (c: string) => unknown }, model: { tick: number }) => {
      both(d);
      twice(d);
      return d.background(model.tick % 2 === 0 ? "#000000" : "#101010");
    },
  });
  const result = await teaRun(teaRunOptions(module, { outDir: tmpDir(), ticks: 4 }));
  assert.equal(result.warnLines.filter((l) => l.includes("same:")).length, 1, result.warnLines.join("\n"));
  assert.equal(result.warnLines.filter((l) => l.includes("pair:")).length, 1, result.warnLines.join("\n"));
  assert.match(result.warnSummary.find((l) => l.startsWith("same:")) ?? "", /^same: ticks 0–3, 4 ticks/u);
});
