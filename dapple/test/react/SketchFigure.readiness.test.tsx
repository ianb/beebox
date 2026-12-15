// <DappleFigure> while its GPU device is still opening: the controls are
// disabled, a runtime that arrives after an unmount or a module swap is never
// applied (and its device goes back), and what changed meanwhile is applied
// when the runtime is ready. linkedom for the DOM, a fake rAF, and a
// stand-in device whose lease the test resolves by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { asPlaygroundModule } from "../../src/browser/sketch-types.js";
import type { Msg, UpdateTools } from "../../src/core/tea.js";
import type { GpuLease } from "../../src/browser/scene/shared-gpu.js";
import { DappleFigure } from "../../src/react/SketchFigure/figure/view.js";
import type { DappleFigureProps } from "../../src/react/SketchFigure/figure/view.js";
import { fakeGpu, fakeLease, settle } from "../fake-dom.js";
import type { FakeLease } from "../fake-dom.js";

// ── DOM + rAF harness (the fake-dom import above installs its own; these replace it) ──

const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
const raf: Array<(now: number) => void> = [];
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  HTMLCanvasElement: window.HTMLCanvasElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (now: number) => void): number => raf.push(cb),
  cancelAnimationFrame: (id: number): void => {
    delete raf[id - 1];
  },
});
Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
  configurable: true,
  value: (kind: string) => (kind === "webgpu" ? { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) } : null),
});

let now = 0;
function pumpFrames(times: number): void {
  for (let i = 0; i < times; i += 1) {
    now += 17;
    for (const cb of raf.splice(0).filter((c): c is (n: number) => void => c !== undefined)) cb(now);
  }
}

function asContainer(el: Element): HTMLElement {
  // eslint-disable-next-line no-restricted-syntax -- test boundary: linkedom's element stands in for the DOM container createRoot types against
  return el as unknown as HTMLElement;
}

/** A device lease the test resolves by hand: one entry per attach. */
interface HeldLeases {
  gpu: NonNullable<DappleFigureProps["gpu"]>;
  /** Hand over the `index`th requested lease; returns it. */
  arrive: (index: number) => FakeLease;
  requested: () => number;
}

function heldLeases(): HeldLeases {
  const waiting: Array<(lease: GpuLease) => void> = [];
  const gpu = fakeGpu(
    () =>
      new Promise<GpuLease>((resolve) => {
        waiting.push(resolve);
      }),
  );
  return {
    gpu,
    arrive: (index) => {
      const lease = fakeLease();
      const resolve = waiting[index];
      assert.ok(resolve !== undefined, `lease ${index} was requested`);
      resolve(lease);
      return lease;
    },
    requested: () => waiting.length,
  };
}

async function mount(element: React.ReactElement): Promise<{ root: Root; host: Element }> {
  const host = document.createElement("div");
  document.body.append(host);
  let root!: Root;
  act(() => {
    root = createRoot(asContainer(host));
  });
  await rerender(root, element);
  return { root, host };
}

async function rerender(root: Root, element: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
    await settle();
  });
}

/** Hand over leases inside act and let their consequences land (the lazy import, the runtime, React state). */
async function arriving(held: HeldLeases, indexes: readonly number[]): Promise<FakeLease[]> {
  const leases: FakeLease[] = [];
  await act(async () => {
    for (const index of indexes) leases.push(held.arrive(index));
    await settle();
  });
  return leases;
}

interface Counted {
  module: DappleFigureProps["module"];
  counts: { draws: number; params: Array<[string, unknown]> };
}

/** A moving sketch (each tick a new model, so each frame draws) that records what it is told. */
function countedModule(params: NonNullable<DappleFigureProps["module"]["accepts"]>["params"]): Counted {
  const counts: Counted["counts"] = { draws: 0, params: [] };
  const module: DappleFigureProps["module"] = {
    accepts: { time: "always", ...(params === undefined ? {} : { params }) },
    size: { width: 40, height: 30 },
    init: () => ({ t: 0 }),
    update: (model: unknown, msg: Msg) => {
      if (msg.type === "param") counts.params.push([msg.name, msg.value]);
      return { t: typeof model === "object" && model !== null && "t" in model && typeof model.t === "number" ? model.t + 1 : 0 };
    },
    draw: () => {
      counts.draws += 1;
      return null;
    },
  };
  return { module, counts };
}

const decl = { speed: { notify: true, type: "number", min: 0, max: 5, default: 1 } } as const;
const textDecl = { answer: { notify: true, type: "text", default: "" } } as const;

function props(extra: Omit<DappleFigureProps, "module"> & { module: DappleFigureProps["module"] }): React.ReactElement {
  return React.createElement(DappleFigure, extra);
}

function disabledInputs(host: Element): boolean[] {
  return [...host.querySelectorAll("input, button, select, textarea")].map((el) => el.hasAttribute("disabled"));
}

// ── tests ────────────────────────────────────────────────────────────

test("unmounting before the device arrives: nothing runs, and the device goes back", async () => {
  const held = heldLeases();
  const { module, counts } = countedModule({});
  const { root } = await mount(props({ module, gpu: held.gpu }));
  assert.equal(held.requested(), 1);
  await act(async () => {
    root.unmount();
  });
  const [lease] = await arriving(held, [0]);
  pumpFrames(3);
  assert.ok(lease !== undefined);
  assert.equal(lease.released, true, "the late lease is released");
  assert.equal(counts.draws, 0, "nothing drew");
});

test("a module replaced before the device arrives: only the second module draws", async () => {
  const held = heldLeases();
  const first = countedModule({});
  const second = countedModule({});
  const { root } = await mount(props({ module: first.module, gpu: held.gpu }));
  await rerender(root, props({ module: second.module, gpu: held.gpu }));
  assert.equal(held.requested(), 2, "each module asked for a device");
  const [leaseA, leaseB] = await arriving(held, [0, 1]);
  assert.ok(leaseA !== undefined && leaseB !== undefined);
  await act(async () => {
    pumpFrames(3);
  });
  assert.equal(first.counts.draws, 0, "the replaced module never drew");
  assert.equal(leaseA.released, true, "its device went back");
  assert.ok(second.counts.draws >= 1, "the current module draws");
  assert.equal(leaseB.released, false, "the current figure keeps its device");
  await act(async () => {
    root.unmount();
  });
  assert.equal(leaseB.released, true);
});

test("a controlled param changed before ready is applied when ready", async () => {
  const held = heldLeases();
  const { module, counts } = countedModule(decl);
  const { root } = await mount(props({ module, params: { speed: 1 }, showControls: false, gpu: held.gpu }));
  await rerender(root, props({ module, params: { speed: 3 }, showControls: false, gpu: held.gpu }));
  assert.deepEqual(counts.params, [], "nothing reaches a runtime that does not exist yet");
  await arriving(held, [0]);
  await act(async () => {
    pumpFrames(3);
  });
  assert.deepEqual(counts.params, [["speed", 3]], "the latest value is dispatched once the runtime exists");
  await act(async () => {
    root.unmount();
  });
});

test("autoplay off: the toolbar waits for the device, and the runtime starts paused", async () => {
  const held = heldLeases();
  const { module, counts } = countedModule({});
  const { root, host } = await mount(props({ module, autoplay: false, gpu: held.gpu }));
  assert.deepEqual(disabledInputs(host), [true, true], "Play and Restart are disabled before ready");
  const play = host.querySelector("button");
  assert.ok(play !== null);
  assert.equal(play.textContent, "Play");
  await act(async () => {
    play.click();
  });
  assert.equal(play.textContent, "Play", "a click on a disabled button does nothing");
  await arriving(held, [0]);
  assert.deepEqual(disabledInputs(host), [false, false], "enabled once ready");
  const drawn = counts.draws;
  await act(async () => {
    pumpFrames(5);
  });
  assert.equal(counts.draws, drawn, "paused: no frame advances");
  await act(async () => {
    host.querySelector("button")?.click();
  });
  await act(async () => {
    pumpFrames(5);
  });
  assert.ok(counts.draws > drawn, "Play starts the loop");
  await act(async () => {
    root.unmount();
  });
});

test("an uncontrolled text control is disabled while the device opens, then live", async () => {
  const held = heldLeases();
  const { module, counts } = countedModule(textDecl);
  const { root, host } = await mount(props({ module, gpu: held.gpu }));
  const input = host.querySelector("input.dapple-text");
  assert.ok(input !== null, "the control is there from the start");
  assert.equal(input.hasAttribute("disabled"), true, "disabled before ready");
  await arriving(held, [0]);
  assert.equal(input.hasAttribute("disabled"), false, "enabled once ready");
  // linkedom lacks `oninput`, so React watches a text box the old way: it starts on focusin
  // (which calls attachEvent) and reads the value at the next keyup. A native setter skips React's value tracker.
  Object.assign(input, { attachEvent: () => {}, detachEvent: () => {} });
  const valueSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  assert.ok(valueSetter !== undefined);
  await act(async () => {
    input.dispatchEvent(new window.Event("focusin", { bubbles: true }));
    valueSetter.call(input, "42");
    input.dispatchEvent(new window.Event("keyup", { bubbles: true }));
    pumpFrames(3);
  });
  assert.deepEqual(counts.params, [["answer", "42"]], "typing reaches the runtime as a param");
  await act(async () => {
    root.unmount();
  });
});

/** A sketch whose `init` notes each `u.clock.date` it was given. */
function datedModule(): { module: DappleFigureProps["module"]; dates: string[] } {
  const dates: string[] = [];
  const accepts = { time: "always", clock: "date" } as const;
  return {
    dates,
    module: asPlaygroundModule({
      size: { width: 40, height: 30 },
      accepts,
      init: (u: UpdateTools<typeof accepts>) => {
        dates.push(u.clock.date);
        return {};
      },
      update: (model: unknown) => model,
      draw: () => null,
    }),
  };
}

const recorded = (host: Element): string => host.querySelector("textarea")?.value ?? "(no recorder)";

test("the recorder shows this run's date line: once ready, after Restart, when opened; a replaced run's recording is cleared", async () => {
  const held = heldLeases();
  const { module } = datedModule();
  const { root, host } = await mount(props({ module, today: "2026-06-21", showRecorder: true, gpu: held.gpu }));
  await arriving(held, [0]);
  assert.match(recorded(host), /"date": "2026-06-21"/u, "ready, before any input");
  await rerender(root, props({ module, today: "2026-11-29", showRecorder: true, gpu: held.gpu }));
  assert.equal(recorded(host), "[]", "the replaced run's recording is gone while the new one starts");
  await arriving(held, [1]);
  assert.match(recorded(host), /"date": "2026-11-29"/u);
  const restart = [...host.querySelectorAll("button")].find((b) => b.textContent === "Restart");
  assert.ok(restart !== undefined);
  await act(async () => {
    restart.dispatchEvent(new window.Event("click", { bubbles: true }));
    await settle();
  });
  assert.match(recorded(host), /"date": "2026-11-29"/u, "after Restart");
  await rerender(root, props({ module, today: "2026-11-29", gpu: held.gpu }));
  await rerender(root, props({ module, today: "2026-11-29", showRecorder: true, gpu: held.gpu }));
  assert.match(recorded(host), /"date": "2026-11-29"/u, "opened after the run started");
  await act(async () => {
    root.unmount();
  });
});

test("unpinned, u.clock.date is the date the figure opened on: read before the device arrives, kept when a seed change recreates the run", async () => {
  const RealDate = globalThis.Date;
  let clock = new RealDate(2026, 10, 29, 23, 59, 59);
  // Keep Date.now and new Date on the same simulated instant.
  class ClockDate extends RealDate {
    static override now(): number { return clock.getTime(); }
    constructor(value?: number | string | Date) {
      super(value ?? clock.getTime());
    }
  }
  Object.defineProperty(globalThis, "Date", { value: ClockDate, configurable: true, writable: true });
  try {
    const held = heldLeases();
    const { module, dates } = datedModule();
    const { root } = await mount(props({ module, seed: 1, gpu: held.gpu }));
    clock = new RealDate(2026, 10, 30, 0, 0, 1);
    await arriving(held, [0]);
    await rerender(root, props({ module, seed: 2, gpu: held.gpu }));
    await arriving(held, [1]);
    await rerender(root, props({ module, seed: 2, today: "2026-06-21", gpu: held.gpu }));
    await arriving(held, [2]);
    assert.deepEqual(dates, ["2026-11-29", "2026-11-29", "2026-06-21"], "a pinned date still re-runs the sketch");
    await act(async () => {
      root.unmount();
    });
  } finally {
    Object.defineProperty(globalThis, "Date", { value: RealDate, configurable: true, writable: true });
  }
});

test("React leaves a clockless module idle and honors a replacement's wake", async () => {
  const held = heldLeases();
  const { module, counts } = countedModule({});
  const deliveries: number[] = [];
  const still = {
    ...module, accepts: { time: "none" } as const,
    init: () => 0,
    update: (model: unknown, msg: Msg) => {
      if (msg.type === "tick") deliveries.push(msg.tick);
      return Number(model) + 1;
    },
  };
  const { root, host } = await mount(props({ module: still, gpu: held.gpu, renderer: "gpu" }));
  await arriving(held, [0]);
  assert.deepEqual(disabledInputs(host), []);
  const start = counts.draws;
  await act(async () => { pumpFrames(120); });
  assert.equal(counts.draws, start);
  assert.deepEqual(deliveries, []);
  const dip = { ...still, accepts: { time: "request" } as const, wake: (n: unknown) => Number(n) < 4 ? "next" as const : "never" as const };
  await rerender(root, props({ module: dip, gpu: held.gpu }));
  await arriving(held, [1]);
  await act(async () => { pumpFrames(120); });
  assert.deepEqual(deliveries, [0, 1, 2, 3]);
  await act(async () => { root.unmount(); });
});
