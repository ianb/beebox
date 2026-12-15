import assert from "node:assert/strict";
import { test } from "node:test";
import { InputsFileError } from "../../src/headless/errors.js";
import { parseTeaInputs } from "../../src/headless/tea-inputs.js";
import type { ParamsDecl } from "../../src/core/tea.js";

const decl: ParamsDecl = {
  speed: { type: "number", min: 0, max: 5, default: 1 },
  trails: { type: "boolean", default: false },
  palette: { type: "select", options: ["warm", "cool"], default: "warm" },
  burst: { type: "button" },
};

test("valid param and button inputs parse against the declaration", () => {
  const inputs = parseTeaInputs(
    [
      { tick: 1, type: "param", name: "speed", value: 2.5 },
      { tick: 2, type: "param", name: "trails", value: true },
      { tick: 3, type: "param", name: "palette", value: "cool" },
      { tick: 4, type: "button", name: "burst" },
      { tick: 5, type: "mousedown", x: 10, y: 20 },
    ],
    decl,
  );
  assert.equal(inputs.length, 5);
  assert.deepEqual(inputs[3], { tick: 4, type: "button", name: "burst" });
  assert.deepEqual(inputs[0], { tick: 1, type: "param", name: "speed", value: 2.5 });
});

test("an unknown param name is a clear error", () => {
  assert.throws(
    () => parseTeaInputs([{ tick: 0, type: "param", name: "nope", value: 1 }], decl),
    (e: unknown) => e instanceof InputsFileError && e.message.includes('no declared param named "nope"'),
  );
});

test("a wrong value type for a number param is a clear error", () => {
  assert.throws(
    () => parseTeaInputs([{ tick: 0, type: "param", name: "speed", value: "fast" }], decl),
    (e: unknown) => e instanceof InputsFileError && e.message.includes('param "speed" expects a finite number'),
  );
});

test("a select value outside its options is a clear error", () => {
  assert.throws(
    () => parseTeaInputs([{ tick: 0, type: "param", name: "palette", value: "neon" }], decl),
    (e: unknown) => e instanceof InputsFileError && e.message.includes('param "palette" expects one of'),
  );
});

test("setting a value on a button param is a clear error", () => {
  assert.throws(
    () => parseTeaInputs([{ tick: 0, type: "param", name: "burst", value: 1 }], decl),
    (e: unknown) => e instanceof InputsFileError && e.message.includes("is a button"),
  );
});

test("pressing a non-button param is a clear error", () => {
  assert.throws(
    () => parseTeaInputs([{ tick: 0, type: "button", name: "speed" }], decl),
    (e: unknown) => e instanceof InputsFileError && e.message.includes('param "speed" is a number, not a button'),
  );
});

test("a mouse entry aims by target, and target with x or y, or an empty target, is an error", () => {
  assert.deepEqual(parseTeaInputs([{ tick: 3, type: "mousedown", target: "pan-left" }], decl), [{ tick: 3, type: "mousedown", target: "pan-left" }]);
  const bad = (entry: object, text: string): void => {
    assert.throws(() => parseTeaInputs([entry], decl), (e: unknown) => e instanceof InputsFileError && e.message.includes(text));
  };
  bad({ tick: 3, type: "mousedown", target: "pan-left", x: 4 }, 'input[0]: give "target" or "x" and "y", not both');
  bad({ tick: 3, type: "mouseup", target: "pan-left", y: 4 }, "not both");
  bad({ tick: 3, type: "mousemove", target: "" }, '"target" must be a non-empty string');
  bad({ tick: 3, type: "mousedown", target: 7 }, '"target" must be a non-empty string');
});

test("a mouseleave has only a tick and a type", () => {
  assert.deepEqual(parseTeaInputs([{ tick: 9, type: "mouseleave" }], decl), [{ tick: 9, type: "mouseleave" }]);
  assert.throws(() => parseTeaInputs([{ tick: 9, type: "mouseleave", x: -20 }], decl), (e: unknown) => e instanceof InputsFileError && e.message.includes('input[0]: a mouseleave has no position or target, only "tick" and "type"; got "x"'));
});

test("a mousepath becomes one mousemove a tick along its points at an even speed, in its place in file order; the moves between its ends are quiet", () => {
  const inputs = parseTeaInputs([
    { tick: 4, type: "mousedown", x: 0, y: 0 },
    { tick: 4, type: "mousepath", points: [[0, 0], [30, 0], [30, 10]], ticks: 4 },
    { tick: 6, type: "keydown", key: "a" },
    { tick: 8, type: "mouseup", x: 30, y: 10 },
  ], decl);
  assert.deepEqual(inputs, [
    { tick: 4, type: "mousedown", x: 0, y: 0 },
    { tick: 4, type: "mousemove", x: 0, y: 0 },
    { tick: 5, type: "mousemove", x: 10, y: 0, quiet: true },
    { tick: 6, type: "mousemove", x: 20, y: 0, quiet: true },
    { tick: 7, type: "mousemove", x: 30, y: 0, quiet: true },
    { tick: 8, type: "mousemove", x: 30, y: 10 },
    { tick: 6, type: "keydown", key: "a" },
    { tick: 8, type: "mouseup", x: 30, y: 10 },
  ]);
  const bad = (entry: object, text: string): void => {
    assert.throws(() => parseTeaInputs([entry], decl), (e: unknown) => e instanceof InputsFileError && e.message.includes(text));
  };
  bad({ tick: 1, type: "mousepath", points: [[0, 0]], ticks: 3 }, '"points" must be a list of two or more [x, y] pairs');
  bad({ tick: 1, type: "mousepath", points: [[0, 0], [1, "a"]], ticks: 3 }, '"points" must be');
  bad({ tick: 1, type: "mousepath", points: [[0, 0], [1, 1]], ticks: 0 }, '"ticks" must be a whole number 1..3599');
  bad({ tick: 1, type: "mousepath", points: [[0, 0], [1, 1]], ticks: 2, to: [3, 3] }, 'a mousepath takes "tick", "type", "points", "ticks" and the modifier keys and "pointerType"; got "to"');
  bad({ tick: 1, type: "mousepath", points: [[0, 0], [1, 1]], ticks: 2, button: "right" }, "a move has no button");
  assert.deepEqual(parseTeaInputs([{ tick: 1, type: "mousepath", points: [[0, 0], [2, 0]], ticks: 1, shift: true }], decl).map((e) => "shift" in e && e.shift), [true, true]);
});

test("mouse entries take modifier keys, a pointer type and, on a press or release, a button; a wrong value names the key", () => {
  assert.deepEqual(parseTeaInputs([{ tick: 1, type: "mousedown", x: 1, y: 2, shift: true, pointerType: "pen", button: "right" }], decl), [{ tick: 1, type: "mousedown", x: 1, y: 2, shift: true, pointerType: "pen", button: "right" }]);
  const bad = (entry: object, text: string): void => {
    assert.throws(() => parseTeaInputs([entry], decl), (e: unknown) => e instanceof InputsFileError && e.message.includes(text));
  };
  bad({ tick: 1, type: "mousedown", x: 1, y: 2, shift: "yes" }, '"shift" must be true or false');
  bad({ tick: 1, type: "mousedown", x: 1, y: 2, pointerType: "stylus" }, '"pointerType" must be one of mouse, touch, pen');
  bad({ tick: 1, type: "mouseup", x: 1, y: 2, button: 0 }, '"button" must be one of left, middle, right, back, forward');
  bad({ tick: 1, type: "mousemove", x: 1, y: 2, button: "left" }, '"button" is for a mousedown or mouseup');
  // An input a browser emitted, saved by its host, parses: its verdict fields are ignored.
  assert.deepEqual(parseTeaInputs([{ tick: 1, type: "mousedown", x: 1, y: 2, handled: ["knob"], changed: true, targets: ["knob"] }], decl), [{ tick: 1, type: "mousedown", x: 1, y: 2 }]);
});

test("MIGRATION-HINT old button presses name the new input type", () => {
  assert.throws(() => parseTeaInputs([{ tick: 0, type: "trigger", name: "burst" }], decl), /"trigger" was renamed to "button"/u);
});

test("MIGRATION-HINT old scheduling fields name their replacements even alongside the new key", () => {
  assert.throws(() => parseTeaInputs([{ frame: 2, tick: 2, type: "snapshot" }], decl), /"frame" was renamed to "tick"/u);
  assert.throws(() => parseTeaInputs([{ tick: 2, type: "mousepath", frames: 5 }], decl), /"frames" was renamed to "ticks"/u);
});
