import assert from "node:assert/strict";
import { test } from "node:test";
import type { DeepReadonly, Msg, UpdateTools } from "../../src/core/tea.js";
import { parseTeaInputs } from "../../src/headless/tea-inputs.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

interface Model {
  picks: number;
}

const sketch = toTeaModule({
  accepts: { time: "always", pointer: ["down", "up"], params: { mode: { type: "select", options: ["a", "b"], default: "a" } } },
  size: { width: 40, height: 40 },
  init: (): Model => ({ picks: 0 }),
  // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
  update: (model: DeepReadonly<Model>, msg: Msg, u: UpdateTools): Model => {
    if (msg.type !== "pointer" || msg.phase !== "down") return { ...model };
    u.handled("pick");
    return { picks: model.picks + 1 };
  },
  draw: () => null,
  summary: (model: Model) => ({ picks: model.picks }),
});

test("the transcript shows summary(model) after a handled input and a param change, not after an unhandled one", async () => {
  const dir = tmpDir();
  const inputs = parseTeaInputs(
    [
      { tick: 1, type: "mousedown", x: 5, y: 5 },
      { tick: 2, type: "mouseup", x: 5, y: 5 },
      { tick: 3, type: "param", name: "mode", value: "b" },
    ],
    sketch.params,
  );
  await teaRun({ ...teaRunOptions(sketch, { outDir: dir, ticks: 5, every: 1 }), inputs });
  const lines = readTranscript(dir).split("\n").filter((line) => line.includes("summary {"));
  assert.equal(lines.length, 2, lines.join("\n"));
  assert.ok(lines.every((line) => line.includes('summary {"picks":1}')));
});

test("a summary export that is not a function is a load error", () => {
  assert.throws(() => toTeaModule({ draw: () => null, summary: 3 }), /"summary" export must be a function/u);
});

test("a summary object that cannot be serialized leaves its line off, warns once, and the run continues", async () => {
  const cyclic = toTeaModule({
    accepts: { time: "always", pointer: ["down"] },
    size: { width: 40, height: 40 },
    init: (): Model => ({ picks: 0 }),
    // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
    update: (model: DeepReadonly<Model>, msg: Msg, u: UpdateTools): Model => {
      if (msg.type !== "pointer" || msg.phase !== "down") return { ...model };
      u.handled("pick");
      return { picks: model.picks + 1 };
    },
    draw: () => null,
    summary: (model: Model) => {
      const data: Record<string, unknown> = { picks: model.picks };
      data["self"] = data;
      return data;
    },
  });
  const dir = tmpDir();
  const inputs = parseTeaInputs(
    [
      { tick: 1, type: "mousedown", x: 5, y: 5 },
      { tick: 2, type: "mousedown", x: 5, y: 5 },
    ],
    cyclic.params,
  );
  await teaRun({ ...teaRunOptions(cyclic, { outDir: dir, ticks: 4, every: 1 }), inputs });
  const transcript = readTranscript(dir).split("\n");
  assert.equal(transcript.filter((line) => line.includes("summary {")).length, 0);
  assert.equal(transcript.filter((line) => line.includes("could not be serialized to JSON")).length, 1);
});
