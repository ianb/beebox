// mountFigure / attachFigure behavior in bare Node, against a minimal fake DOM
// (no jsdom: the surface the mount code touches is small enough to fake
// honestly, and node --test runs each file in its own process so the globals
// installed here can't leak into the SSR test's asserted-DOM-free env).
import assert from "node:assert/strict";
import { test } from "node:test";
import { attachFigure, mountFigure, sanitizeInitialParams, type EmittedEvent } from "@ianb/dapple/browser";
import type { DrawTools, Msg, UpdateTools } from "@ianb/dapple";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { asPlaygroundModule } from "../../src/browser/sketch-types.js";
import { FakeElement, asHTMLCanvas, asHTMLElement, rafState, runFrames, captureWarnings, captureWarningsAsync, decl, makeModule, fakeGpu, settle } from "../fake-dom.js";


// ── tests ────────────────────────────────────────────────────────────

test("mountFigure mounts a canvas + generated panel and runs the loop", async () => {
  const mount = new FakeElement("div");
  const { module, counters } = makeModule();
  const teardown = mountFigure(asHTMLElement(mount), { module, gpu: fakeGpu() });
  assert.deepEqual(teardown.accepts?.pointer, ["drag", "hover"]);
  await settle();

  const container = mount.children[0];
  assert.ok(container !== undefined && container.className === "dapple-figure", "a .dapple-figure container is appended");
  const canvas = container.find((el) => el.tagName === "canvas");
  assert.ok(canvas !== null, "a canvas is created");
  assert.equal(canvas.width, 120, "canvas width comes from module.size");
  assert.equal(canvas.height, 90, "canvas height comes from module.size");
  assert.ok(counters.draws >= 1, "starting image is drawn at mount");

  const panel = container.find((el) => el.className === "dapple-params");
  assert.ok(panel !== null, "params panel renders by default when the module declares params");
  const slider = panel.find((el) => el.type === "range");
  assert.equal(slider?.value, "1", "number control shows the declared default");
  const choices = panel.find((el) => el.className === "dapple-choices");
  assert.deepEqual(
    choices?.children.map((label) => [label.children[0]?.value, label.children[0]?.checked]),
    [
      ["sky", true],
      ["ember", false],
    ],
    "a select param is a row of toggle buttons with its default pressed",
  );
  assert.ok(panel.find((el) => el.className === "dapple-param-button") !== null, "button control renders");
  assert.equal(container.find((el) => el.className === "dapple-toolbar"), null, "no transport toolbar by default");

  const before = counters.draws;
  runFrames(4);
  assert.ok(counters.draws > before, "the rAF loop advances frames");
  teardown();
});

test("transport toolbar renders on request; panel:false suppresses controls", async () => {
  const mount = new FakeElement("div");
  const { module } = makeModule();
  const teardown = mountFigure(asHTMLElement(mount), { module, transport: true, panel: false, gpu: fakeGpu() });
  await settle();

  const container = mount.children[0];
  assert.ok(container !== undefined, "container mounted");
  assert.equal(container.find((el) => el.className === "dapple-params"), null, "panel suppressed");
  const toolbar = container.find((el) => el.className === "dapple-toolbar");
  assert.ok(toolbar !== null, "transport toolbar renders");
  const playPause = toolbar.find((el) => el.tagName === "button" && (el.textContent === "Pause" || el.textContent === "Play"));
  assert.equal(playPause?.textContent, "Pause", "autoplay default shows Pause");
  playPause?.click();
  assert.equal(playPause?.textContent, "Play", "clicking toggles to Play (paused)");
  teardown();
});

test("a non-TEA module throws a typed error and mounts nothing", () => {
  const mount = new FakeElement("div");
  assert.throws(
    () => mountFigure(asHTMLElement(mount), { module: 42 }),
    (e: unknown) => e instanceof Error && e.name === "SketchMountError",
    "a non-object module is a SketchMountError",
  );
  assert.throws(
    () => mountFigure(asHTMLElement(mount), { module: {} }),
    (e: unknown) => e instanceof Error && e.name === "CliError" && e.message.includes("must export draw"),
    "a module without draw fails the shared TEA validator",
  );
  assert.equal(mount.children.length, 0, "nothing is left mounted after a throw");
});

test("initialParams: unknown keys and type mismatches warn and fall back to defaults", async () => {
  const mount = new FakeElement("div");
  const { module } = makeModule();
  let teardown: () => void = () => {
    // replaced by the real teardown inside captureWarnings below
  };
  const warnings = await captureWarningsAsync(async () => {
    teardown = mountFigure(asHTMLElement(mount), {
      module,
      initialParams: { speed: 3, bogus: 1, tone: "nope", glow: "yes" },
      gpu: fakeGpu(),
    });
    await settle();
  });
  assert.equal(warnings.length, 3, "one warning per rejected override (bogus, tone, glow)");
  assert.ok(warnings.some((w) => w.includes('"bogus"')), "unknown name is named");
  assert.ok(warnings.some((w) => w.includes('"tone"')), "out-of-options select value is named");
  assert.ok(warnings.some((w) => w.includes('"glow"')), "type-mismatched boolean is named");

  const container = mount.children[0];
  const slider = container?.find((el) => el.type === "range");
  assert.equal(slider?.value, "3", "the valid override applies");
  const checkbox = container?.find((el) => el.type === "checkbox");
  assert.equal(checkbox?.checked, true, "rejected boolean override falls back to its declared default");
  teardown();
});

test("sanitizeInitialParams rejects values aimed at button params", () => {
  const warnings = captureWarnings(() => {
    const out = sanitizeInitialParams({ decl, overrides: { reset: 1 } });
    assert.deepEqual(out, {}, "a button cannot hold a value");
  });
  assert.equal(warnings.length, 1, "the rejected button override warns");
});

test("teardown cancels the rAF loop, removes listeners, and unmounts the DOM", async () => {
  const mount = new FakeElement("div");
  const { module } = makeModule();
  const teardown = mountFigure(asHTMLElement(mount), { module, gpu: fakeGpu() });
  await settle();
  runFrames(1);
  const container = mount.children[0];
  const canvas = container?.find((el) => el.tagName === "canvas");
  assert.ok(canvas !== null && canvas !== undefined, "canvas present before teardown");
  assert.ok(rafState.pending.size > 0, "the loop has a pending frame before teardown");
  assert.equal(canvas.addedListeners, 6, "pointer wiring attached its listeners (a sketch without keys gets no key listeners)");

  teardown();
  assert.equal(rafState.pending.size, 0, "teardown cancels the pending animation frame");
  assert.equal(canvas.removedListeners, 6, "teardown removes every input listener");
  assert.equal(mount.children.length, 0, "teardown removes the container from the mount");
});

test("onEvent carries the engagement verdict (handled names + model-reference change)", async () => {
  interface Model {
    hits: number;
  }
  const raw = {
    accepts: { pointer: ["down", "hover"], keys: ["a"] },
    size: { width: 50, height: 50 },
    init: (): Model => ({ hits: 0 }),
    // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
    update: (model: Model, msg: Msg, u: UpdateTools): Model => {
      switch (msg.type) {
        case "pointer":
          if (msg.phase !== "down") return model;
          u.handled("pick");
          return { hits: model.hits + 1 }; // named AND changed
        case "key":
          return { hits: model.hits }; // new reference, unnamed → changed only
        default:
          return model; // tick, mousemove, …: same reference
      }
    },
    draw: () => null,
  };
  const canvas = new FakeElement("canvas");
  canvas.width = 50;
  canvas.height = 50;
  const emitted: EmittedEvent[] = [];
  const attached = attachFigure(asHTMLCanvas(canvas), {
    module: asPlaygroundModule(raw),
    seed: 1,
    paused: false,
    onCompletedTicks: () => {},
    onEvent: (entry) => emitted.push(entry),
    gpu: fakeGpu(),
  });
  const runtime = await attached.ready;

  runtime.pointer({ type: "mousedown", x: 10, y: 10 });
  runFrames(2);
  runtime.key({ type: "keydown", key: "a" });
  runFrames(2);
  runtime.pointer({ type: "mousemove", x: 12, y: 12 });
  runFrames(2);

  const down = emitted.find((e) => e.type === "mousedown");
  assert.deepEqual(down?.handled, ["pick"], "a named u.handled() streams the name");
  assert.equal(down?.changed, true, "the down also changed the model reference");
  const keyEntry = emitted.find((e) => e.type === "keydown");
  assert.deepEqual(keyEntry?.handled, [], "the unnamed keydown streams no names");
  assert.equal(keyEntry?.changed, true, "a new model reference reports changed:true");
  const moveEntry = emitted.find((e) => e.type === "mousemove");
  assert.deepEqual(moveEntry?.handled, [], "the move named nothing");
  assert.equal(moveEntry?.changed, false, "a same-reference return reports changed:false");
  attached.teardown();
});

test("the headless loader ignores a default export (dual-export entries)", () => {
  const { module } = makeModule();
  const dual = { ...module, default: (): null => null };
  const loaded = toTeaModule(dual);
  assert.equal(typeof loaded.update, "function", "the named exports load normally");
  assert.equal("default" in loaded, false, "the loaded module carries no default export");
});

test("update returning undefined (an unhandled msg) surfaces a typed error naming the msg type", async () => {
  const mount = new FakeElement("div");
  const module = {
    accepts: { time: "always", pointer: ["drag", "hover"] },
    size: { width: 120, height: 90 },
    init: () => ({ t: 0 }),
    // A box sketch whose update switch has no case for "tick" — the empty body
    // implicitly returns undefined, exactly as a fall-through switch would. The
    // runtime's #fold guard throws UnhandledMsgError rather than letting the
    // model silently become undefined and crash draw downstream.
    update: () => {},
    draw: () => null,
  };
  // The loop catches a frame throw, stops, and reports the error once (default
  // channel is console.error). The first rAF frame only establishes the time
  // baseline (dt=0, no fold); the second accumulates a step and folds the tick
  // that throws.
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  let teardown: () => void = () => {};
  try {
    teardown = mountFigure(asHTMLElement(mount), { module, gpu: fakeGpu() });
    await settle();
    runFrames(2);
  } finally {
    console.error = original;
  }
  const thrown = errors.flat().find((e): e is Error => e instanceof Error);
  assert.ok(thrown !== undefined && thrown.name === "UnhandledMsgError", "an UnhandledMsgError was surfaced");
  assert.ok(thrown.message.includes("tick"), "the error names the unhandled msg type");
  teardown();
});

test("mountFigure keeps a module's sound export, so its runtime collects voices", async () => {
  const mount = new FakeElement("div");
  const { module } = makeModule();
  let calls = 0;
  const teardown = mountFigure(asHTMLElement(mount), {
    module: {
      ...module,
      sound: () => {
        calls += 1;
        return [];
      },
    },
    gpu: fakeGpu(),
  });
  await settle();
  runFrames(3);
  assert.ok(calls > 0, "sound() ran after ticks");
  teardown();
});

test("touch drives the sketch: a drag arrives as mousedown/mousemove/mouseup, page scrolling is off, a second finger is ignored", async () => {
  const seen: string[] = [];
  const raw = {
    accepts: { time: "always", pointer: ["drag", "hover"] },
    size: { width: 50, height: 50 },
    init: (): null => null,
    // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
    update: (model: null, msg: Msg, _u: UpdateTools): null => {
      if (msg.type !== "tick") seen.push(`${msg.type === "pointer" ? `pointer ${msg.phase}` : msg.type} ${"x" in msg ? `${msg.x},${msg.y}` : ""}`.trim());
      return model;
    },
    draw: () => null,
  };
  const canvas = new FakeElement("canvas");
  canvas.width = 50;
  canvas.height = 50;
  const attached = attachFigure(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu() });
  await attached.ready;
  assert.equal(canvas.style["touchAction"], "none", "a drag on the canvas does not scroll the page");

  const touch = (pointerId: number, at: { x: number; y: number; isPrimary?: boolean }): object => ({ pointerId, isPrimary: at.isPrimary ?? true, pointerType: "touch", clientX: at.x, clientY: at.y });
  canvas.fire("pointerdown", touch(7, { x: 10, y: 10 }));
  assert.deepEqual([...canvas.captured], [7], "the finger is captured, so sliding off the canvas still reports");
  canvas.fire("pointerdown", touch(8, { x: 40, y: 40, isPrimary: false }));
  canvas.fire("pointermove", touch(8, { x: 41, y: 41, isPrimary: false }));
  canvas.fire("pointermove", touch(7, { x: 20, y: 15 }));
  // The browser takes the touch (e.g. a system gesture): the press still ends.
  canvas.fire("pointercancel", touch(7, { x: 20, y: 15 }));
  canvas.fire("lostpointercapture", touch(7, { x: 20, y: 15 }));
  runFrames(2);
  assert.deepEqual(seen, ["pointer down 10,10", "pointer move 20,15", "pointer up 20,15"]);
  assert.deepEqual([...canvas.captured], [], "capture released");
  // A leave while pressed is held back (capture keeps the moves); one after the release, and only the primary pointer's, is sent.
  canvas.fire("pointerdown", touch(7, { x: 10, y: 10 }));
  canvas.fire("pointerleave", touch(7, { x: 60, y: 10 }));
  canvas.fire("pointerup", touch(7, { x: 60, y: 10 }));
  canvas.fire("pointerleave", touch(8, { x: 60, y: 10, isPrimary: false }));
  canvas.fire("pointerleave", touch(7, { x: 60, y: 10 }));
  runFrames(2);
  assert.deepEqual(seen.slice(3), ["pointer down 10,10", "pointer up 60,10", "pointer leave"]);
  attached.teardown();
});

for (const [pointer, recorded] of [
  [["up"], ["mouseup"]],
  [["down", "up"], ["mousedown", "mouseup"]],
  [["click"], ["mousedown", "mouseup"]],
] as const) {
  test(`a mouse press and release on a resting figure delivers ${pointer.join(" then ")}`, async t => {
    // Playback timestamps sleeping inputs with performance.now(). Keep it on the fake frame clock.
    t.mock.method(performance, "now", () => rafState.now);
    const accepts = { time: "request", keys: ["r"], pointer } as const;
    const seen: string[] = [];
    const events: EmittedEvent[] = [];
    const module = {
      accepts,
      size: { width: 500, height: 300 },
      init: () => false,
      // eslint-disable-next-line max-params -- TEA update receives the model, message and tools
      update(lit: boolean, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>) {
        if (msg.type !== "pointer") return lit;
        seen.push(msg.phase);
        if (msg.phase === "down" || (msg.phase === "up" && msg.cancelled)) return lit;
        u.handled("light");
        return !lit;
      },
      summary: (lit: boolean) => ({ lit }),
      wake: () => "never",
      draw: () => null,
    };
    const mount = new FakeElement("div");
    const handle = mountFigure(asHTMLElement(mount), { module, gpu: fakeGpu(), onEvent: e => events.push(e) });
    await settle();
    const canvas = mount.find(el => el.tagName === "canvas");
    assert.ok(canvas);
    assert.ok(handle.atRest);
    assert.equal(canvas.getAttribute("data-dapple-keys"), "wants");
    const mouse = { pointerId: 1, isPrimary: true, pointerType: "mouse", button: 0, clientX: 250, clientY: 150 };
    // An unmatched DOM release is ignored, even for a figure that asks only for up.
    canvas.fire("pointerup", { ...mouse, type: "pointerup" });
    canvas.fire("pointerdown", { ...mouse, type: "pointerdown" });
    assert.ok(canvas.captured.has(1));
    canvas.fire("pointerup", { ...mouse, type: "pointerup" });
    canvas.fire("lostpointercapture", { ...mouse, type: "lostpointercapture" });
    runFrames(2);
    assert.deepEqual(seen, pointer);
    assert.deepEqual(events.map(e => e.type), recorded);
    assert.deepEqual(events.at(-1)?.summary, { lit: true });
    handle.dispose();
  });
}

test("up alone captures the press but only delivers and records releases, including cancellation", async () => {
  const seen: string[] = [];
  const module = asPlaygroundModule({
    accepts: { pointer: ["up"] },
    update(model: undefined, msg: Msg) {
      if (msg.type === "pointer") seen.push(msg.phase === "up" && msg.cancelled ? "cancel" : msg.phase);
      return model;
    },
    draw: () => null,
  });
  const canvas = new FakeElement("canvas");
  const attached = attachFigure(asHTMLCanvas(canvas), { module, seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu() });
  const runtime = await attached.ready;
  const pen = { pointerId: 1, isPrimary: true, pointerType: "pen", clientX: 12, clientY: 8 };
  for (const end of ["pointerup", "pointercancel"]) {
    canvas.fire("pointerdown", pen);
    assert.ok(canvas.captured.has(1));
    canvas.fire("pointermove", pen);
    canvas.fire(end, { ...pen, type: end });
    canvas.fire("lostpointercapture", pen);
    runFrames(1);
  }
  assert.deepEqual(seen, ["up", "cancel"]);
  assert.doesNotMatch(runtime.inputsJSON(), /mousedown|mousemove/u);
  assert.equal(runtime.inputsJSON().match(/mouseup/gu)?.length, 2);
  attached.teardown();
});

test("a press keeps its button to its release, even when a cancel or a lost capture ends it; modifiers ride on every message", async () => {
  const seen: string[] = [];
  const raw = {
    accepts: { time: "always", pointer: ["drag", "hover"] },
    size: { width: 50, height: 50 },
    init: (): null => null,
    // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
    update: (model: null, msg: Msg, _u: UpdateTools): null => {
      if (msg.type === "pointer" && (msg.phase === "down" || msg.phase === "up")) seen.push(`pointer ${msg.phase} ${msg.button ?? "?"}${msg.shift === true ? " shift" : ""} ${msg.pointerType ?? "?"}`);
      return model;
    },
    draw: () => null,
  };
  const canvas = new FakeElement("canvas");
  canvas.width = 50;
  canvas.height = 50;
  const attached = attachFigure(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu() });
  await attached.ready;
  const mouse = (button: number, shiftKey: boolean): object => ({ pointerId: 1, isPrimary: true, pointerType: "mouse", button, shiftKey, altKey: false, ctrlKey: false, metaKey: false, clientX: 10, clientY: 10 });
  for (const [press, end, how] of [[3, 3, "pointerup"], [2, -1, "pointercancel"], [0, -1, "lostpointercapture"], [7, 7, "pointerup"]] as const) {
    canvas.fire("pointerdown", mouse(press, press === 2));
    canvas.fire(how, mouse(end, false));
    runFrames(1);
  }
  assert.deepEqual(seen, ["pointer down back mouse", "pointer up back mouse", "pointer down right shift mouse", "pointer up right mouse", "pointer down left mouse", "pointer up left mouse", "pointer down left mouse", "pointer up left mouse"]);
  attached.teardown();
});

test("a figure whose update returns undefined for a pointer leave is reported like any other unhandled message", async () => {
  const errors: unknown[] = [];
  const raw = {
    accepts: { time: "always", pointer: ["drag", "hover"] },
    size: { width: 50, height: 50 },
    init: () => ({ n: 0 }),
    // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
    update: (model: { n: number }, msg: Msg, _u: UpdateTools): { n: number } | undefined => (msg.type === "pointer" && msg.phase === "leave" ? undefined : { n: model.n + 1 }),
    draw: () => null,
  };
  const canvas = new FakeElement("canvas");
  const attached = attachFigure(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onCompletedTicks: () => {}, onError: (e) => errors.push(e), gpu: fakeGpu() });
  await attached.ready;
  canvas.fire("pointerleave", { pointerId: 1, isPrimary: true, pointerType: "mouse", clientX: 60, clientY: 10 });
  runFrames(3);
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof Error);
  assert.match(errors[0].message, /update\(\) returned undefined for msg type "pointer" \(phase "leave"\)/u);
  attached.teardown();
});

test("a handled event carries the sketch's summary(model) after the fold; a throwing summary warns once and the sketch runs on", async () => {
  interface Model {
    hits: number;
  }
  const make = (summary: (model: Model) => Record<string, unknown>) => ({
    accepts: { pointer: ["down", "hover"] },
    size: { width: 50, height: 50 },
    init: (): Model => ({ hits: 0 }),
    // eslint-disable-next-line max-params -- TEA contract: update(model, msg, util) is the framework-defined fold signature
    update: (model: Model, msg: Msg, u: UpdateTools): Model => {
      if (msg.type !== "pointer" || msg.phase !== "down") return model;
      u.handled("pick");
      return { hits: model.hits + 1 };
    },
    draw: () => null,
    summary,
  });
  const run = async (raw: object): Promise<EmittedEvent[]> => {
    const canvas = new FakeElement("canvas");
    canvas.width = 50;
    canvas.height = 50;
    const emitted: EmittedEvent[] = [];
    const attached = attachFigure(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onCompletedTicks: () => {}, onEvent: (entry) => emitted.push(entry), gpu: fakeGpu() });
    const runtime = await attached.ready;
    for (const x of [10, 20]) {
      runtime.pointer({ type: "mousedown", x, y: 10 });
      runFrames(2);
    }
    runtime.pointer({ type: "mousemove", x: 12, y: 12 });
    runFrames(2);
    return emitted;
  };
  const emitted = await run(make((model) => ({ hits: model.hits })));
  assert.deepEqual(emitted.filter((e) => e.type === "mousedown").map((e) => e.summary), [{ hits: 1 }, { hits: 2 }], "the model after each fold");
  assert.equal(emitted.find((e) => e.type === "mousemove")?.summary, undefined, "an unhandled input carries none");

  let failing: EmittedEvent[] = [];
  const warnings = await captureWarningsAsync(async () => {
    failing = await run(make(() => {
      throw new Error("bad summary");
    }));
  });
  assert.equal(failing.filter((e) => e.type === "mousedown").length, 2, "both clicks still stream");
  assert.ok(failing.every((e) => e.summary === undefined));
  assert.equal(warnings.filter((w) => w.includes("summary(model) threw")).length, 1, "one warning");
  const invalid = await captureWarningsAsync(async () => {
    await run({ ...make(() => ({})), summary: () => [] });
  });
  assert.equal(invalid.filter((w) => w.includes("returned an array") && w.includes("docs/input-messages.md#summary")).length, 1);
});

test("the mountFigure handle drives params from the host: validated like a panel edit, a user gesture, queued before the figure runs", async () => {
  const mount = new FakeElement("div");
  const base = makeModule().module;
  const module = { ...base, accepts: { time: "always", params: { ...decl, steps: { type: "number", min: 0, max: 10, default: 0, step: 2 } } } };
  const reported: (number | boolean | string | undefined)[] = [];
  let unlocks = 0;
  const handle = mountFigure(asHTMLElement(mount), {
    module,
    gpu: fakeGpu(),
    inspect: (f) => {
      f.runtime.enableSound = () => {
        unlocks += 1;
      };
    },
    onParamsChange: (values) => reported.push(values["speed"]),
  });
  // Before the figure runs: the call waits; there is no runtime yet whose sound it could unlock.
  handle.setParam("speed", 2);
  await settle();
  runFrames(2);
  await settle();
  assert.deepEqual(reported, [2], "a call made before the figure ran applies once it does, and onParamsChange reports it");
  const slider = (): string | undefined => mount.children[0]?.find((el) => el.className === "dapple-params")?.find((el) => el.type === "range")?.value;
  assert.equal(slider(), "2", "the panel shows the host's value");

  handle.setParam("speed", 3);
  handle.setParam("speed", 4);
  runFrames(1);
  await settle();
  assert.equal(slider(), "4", "two host writes in one frame: the panel shows the last");
  assert.equal(unlocks, 2, "each host setParam unlocks sound at once, as a panel edit does");

  reported.length = 0;
  const warnings = captureWarnings(() => {
    handle.setParam("nope", 1);
    handle.setParam("toString", 1);
    handle.setParam("glow", 3);
    handle.setParam("speed", 99);
    handle.setParam("steps", 3);
    handle.press("speed");
    handle.press("reset");
  });
  runFrames(2);
  assert.ok(warnings.some((w) => w.includes("\"nope\"") && w.includes("declares no such param")), "an unknown name warns, as a panel edit would");
  assert.ok(warnings.some((w) => w.includes("\"toString\"") && w.includes("declares no such param")), "an inherited property name is unknown too");
  assert.ok(warnings.some((w) => w.includes("\"glow\"") && w.includes("not a boolean")), "a mismatched value warns");
  assert.ok(warnings.some((w) => w.includes("\"speed\"") && w.includes("clamped 99")), "an out-of-range number is clamped");
  assert.ok(warnings.some((w) => w.includes("button \"speed\"")), "pressing a non-button param warns");
  assert.ok(warnings.some((w) => w.includes("\"steps\"") && w.includes("off its step 2")), "an off-step value for a whole-number step is refused, as the panel's field does");
  assert.deepEqual(reported, [5], "only the clamped speed applied");
  assert.equal(unlocks, 9, "each host call unlocks sound, a refused one included");

  assert.equal(typeof handle, "function", "the handle is still the teardown function");
  handle.dispose();
  assert.equal(mount.children.length, 0, "dispose removes the figure");
  const late = captureWarnings(() => {
    handle();
    handle.setParam("speed", 1);
    handle.press("nope");
  });
  assert.deepEqual(reported, [5], "calls after dispose do nothing");
  assert.deepEqual(late, [], "and say nothing");
});

test("a restart from the transport reports the reset params to the host", async () => {
  const mount = new FakeElement("div");
  const { module } = makeModule();
  const reported: (number | boolean | string | undefined)[] = [];
  const handle = mountFigure(asHTMLElement(mount), { module, transport: true, gpu: fakeGpu(), onParamsChange: (values) => reported.push(values["speed"]) });
  await settle();
  handle.setParam("speed", 3);
  runFrames(2);
  mount.children[0]?.find((el) => el.tagName === "button" && el.textContent === "Restart")?.click();
  assert.deepEqual(reported, [3, 1], "the host hears the change, then the declared default the restart restored");
  handle.dispose();
});

test("the panel puts neighboring buttons in one button row; a slider between them splits the row", async () => {
  const rowsOf = async (params: Record<string, unknown>): Promise<string[][]> => {
    const mount = new FakeElement("div");
    const { module } = makeModule();
    const teardown = mountFigure(asHTMLElement(mount), { module: { ...module, accepts: { params } }, gpu: fakeGpu() });
    await settle();
    const panel = mount.find((el) => el.className === "dapple-params");
    const rows = (panel?.children ?? []).filter((el) => el.className === "dapple-button-row").map((row) => row.children.map((b) => b.textContent));
    teardown();
    return rows;
  };
  assert.deepEqual(
    await rowsOf({ measure: { type: "button", label: "Measure next wavelength" }, reset: { type: "button", label: "Start over" } }),
    [["Measure next wavelength", "Start over"]],
    "two neighboring buttons: one row, in declaration order",
  );
  const split = await rowsOf({ measure: { type: "button" }, speed: { type: "number", min: 0, max: 2, default: 1 }, reset: { type: "button" } });
  assert.equal(split.length, 2, "a slider between two buttons keeps declaration order: two rows");
});

test("an input-free figure leaves pointer handling to the page", async () => {
  const canvas = new FakeElement("canvas");
  const module = { draw: () => null };
  const attached = attachFigure(asHTMLCanvas(canvas), { module, seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu() });
  await settle();
  assert.equal(canvas.addedListeners, 0);
  attached.teardown();
});

test("a figure with messages but no model can return its undefined model", async () => {
  const seen: string[] = [];
  const module = {
    accepts: { params: { go: { type: "button" } } },
    update(model: undefined, msg: { type: "button" }) {
      seen.push(msg.type);
      return model;
    },
    draw: () => null,
  };
  const errors: unknown[] = [];
  const attached = attachFigure(asHTMLCanvas(new FakeElement("canvas")), { module: asPlaygroundModule(module), seed: 1, paused: false, onCompletedTicks: () => {}, onError: e => errors.push(e), gpu: fakeGpu() });
  const runtime = await attached.ready;
  runtime.press("go");
  runFrames(2);
  attached.teardown();
  assert.deepEqual(seen, ["button"]);
  assert.deepEqual(errors, []);
});

test("automatic SVG, accessible description and focus follow the figure declaration", async () => {
  for (const keys of [false, true]) {
    const parent = new FakeElement("div");
    const canvas = new FakeElement("canvas");
    parent.append(canvas);
    canvas.setAttribute("aria-description", "Host");
    const module = asPlaygroundModule({
      ...(keys && { accepts: { keys: ["w"] } }),
      init: () => 0, update: () => 0,
      draw: (d: DrawTools) => d.circle(30, 30, 10, { fill: "blue", name: "Water" }),
    });
    const attached = attachFigure(asHTMLCanvas(canvas), {
      module, seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu(), manifest: { description: "A pond" },
    });
    assert.ok(await attached.ready);
    assert.equal(canvas.getAttribute("aria-description"), "A pond");
    assert.equal(canvas.getAttribute("tabindex") === "0", keys);
    const layer = parent.find(el => el.className === "dapple-svg");
    assert.ok(layer);
    const named = layer.find(el => el.getAttribute("aria-label") === "Water");
    assert.ok(named?.find(el => el.tagName === "title"));
    attached.teardown();
    assert.equal(canvas.getAttribute("aria-description"), "Host");
    assert.equal(parent.find(el => el.className === "dapple-svg"), null);
  }
});

test("the host can override a preferred SVG renderer", async () => {
  const parent = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  parent.append(canvas);
  const module = asPlaygroundModule({ init: () => 0, update: () => 0, draw: () => [] });
  const attached = attachFigure(asHTMLCanvas(canvas), {
    module, seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu(),
    renderer: "gpu", manifest: { renderers: { preferred: "svg" } },
  });
  assert.ok(await attached.ready);
  assert.equal(parent.find(el => el.className === "dapple-svg"), null);
  attached.teardown();
});

test("a still that needs bristles falls back from automatic SVG before ready", async () => {
  const parent = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  parent.append(canvas);
  const module = asPlaygroundModule({
    init: () => 0, update: () => 0,
    draw: (d: DrawTools) => d.line(0, 0, 50, 50, { stroke: "black", strokeWidth: 2, brush: "bristle" }),
  });
  const logs: string[] = [];
  const attached = attachFigure(asHTMLCanvas(canvas), {
    module, seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu(), onLog: e => logs.push(e.message),
  });
  assert.ok(await attached.ready);
  assert.ok(logs.some(s => s.includes("unsupported in SVG")));
  assert.equal(parent.find(el => el.className === "dapple-svg"), null);
  attached.teardown();
});
