// `html` lines in a headless run (plan:dapple-html-layer, tracks B and E):
// a recorded line is folded even when the tick before did not draw what it
// names (a paused browser recording holds an open and a follow at one tick),
// with an informational line, not a warning; a press on the canvas released
// over a card's box still reaches the sketch; a Markdown problem warns once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { parseTeaInputs } from "../../src/headless/tea-inputs.js";
import type { Msg, UpdateTools, DrawTools } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

interface Model {
  open: string | undefined;
  seen: string[];
}

const module = toTeaModule({
  accepts: { time: "always", pointer: ["down", "up"], html: ["press", "link", "close"] },
  size: { width: 200, height: 120 },
  init: (): Model => ({ open: undefined, seen: [] }),
  update: (...[model, msg, u]: [Model, Msg, UpdateTools]): Model => {
    if (msg.type === "pointer" && msg.phase !== "move" && msg.phase !== "leave") {
      u.handled(`pointer-${msg.phase}`);
      return { ...model, open: msg.phase === "down" ? "a" : model.open, seen: [...model.seen, `pointer ${msg.phase}`] };
    }
    if (msg.type !== "html") return model;
    u.handled(`${msg.event}-${msg.key}`);
    const open = msg.event === "link" ? msg.msg : msg.event === "close" ? undefined : model.open;
    return { open, seen: [...model.seen, `${msg.event} ${msg.key}`] };
  },
  draw: (d: DrawTools, model: Model) => [
    d.rect(10, 10, 60, 60, { fill: "#888", name: "spot" }),
    model.open !== undefined && d.popup(`card-${model.open}`, { x: 40, y: 80 }, `to [b](#msg:b) and <i>raw</i> ${model.open}`, { side: "bottom", close: true }),
  ],
});

test("a follow recorded in the same tick as the open replays, with a note instead of a warning", async () => {
  // As a paused browser records: the press opens card-a, then the person follows its link, both at tick 2.
  const inputs = parseTeaInputs([
    { tick: 2, type: "mousedown", x: 40, y: 40 },
    { tick: 2, type: "html", event: "link", key: "card-a", msg: "b" },
    { tick: 5, type: "html", event: "close", key: "card-b" },
    { tick: 6, type: "html", event: "press", key: "nothing" },
  ], module.params);
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, ticks: 8, inputs }));
  assert.deepEqual(result.errors, []);
  const t = readTranscript(dir);
  assert.match(t, /html link card-a: the tick before drew no #msg:b link in popup "card-a" \(it drew no HTML nodes\); folded anyway/u);
  assert.doesNotMatch(t, /warn.*the tick before drew no/u, "a note, not a warning");
  assert.match(t, /html link card-a "b" → link-card-a/u, "the link was folded");
  assert.match(t, /html close card-b → close-card-b/u);
  assert.match(t, /html press nothing: the tick before drew no enabled button "nothing" \(it drew no HTML nodes\)/u);
  assert.equal((t.match(/popup\("card-b"\): raw HTML is shown as text: ` <i> `/gu) ?? []).length, 1, "a Markdown problem warns once per popup, over ticks 3 to 4");
});

test("a press on the canvas released over a card's box reaches the figure", async () => {
  const inputs = parseTeaInputs([
    { tick: 2, type: "mousedown", x: 40, y: 40 },
    // card-a is open below (40,80) from tick 2; the release lands inside its box.
    { tick: 4, type: "mouseup", x: 40, y: 100 },
  ], module.params);
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, ticks: 6, inputs }));
  assert.deepEqual(result.errors, []);
  assert.match(readTranscript(dir), /pointer up \(40,100\) → pointer-up/u);
});
