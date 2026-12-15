// The browser figure starts asynchronously and needs WebGPU: how a figure fails
// (no WebGPU, no adapter, no context, a throwing frame) and what teardown does
// before the device arrives. Shared fake DOM and stand-in device.
import assert from "node:assert/strict";
import { test } from "node:test";
import { NoGpuAdapterError, NoWebGpuError, SketchMountError, attachFigure, mountFigure } from "@ianb/dapple/browser";
import type { GpuLease } from "../../src/browser/scene/shared-gpu.js";
import { asPlaygroundModule } from "../../src/browser/sketch-types.js";
import { FakeElement, asHTMLCanvas, asHTMLElement, fakeGpu, fakeLease, makeModule, rafState, runFrames, settle } from "../fake-dom.js";
import type { FakeLease } from "../fake-dom.js";
import type { SceneFigure } from "../../src/browser/scene/figure/start.js";

function attach(options: { gpu?: ReturnType<typeof fakeGpu>; errors: unknown[]; module?: object; canvas?: FakeElement }): ReturnType<typeof attachFigure> {
  const canvas = options.canvas ?? new FakeElement("canvas");
  canvas.width = 120;
  canvas.height = 90;
  return attachFigure(asHTMLCanvas(canvas), {
    module: asPlaygroundModule(options.module ?? makeModule().module),
    seed: 1,
    paused: false,
    onCompletedTicks: () => {},
    onError: (e) => options.errors.push(e),
    ...(options.gpu === undefined ? {} : { gpu: options.gpu }),
  });
}

/** True when `promise` resolved within a settle. */
async function resolvesSoon(promise: Promise<unknown>): Promise<boolean> {
  let resolved = false;
  void promise.then(() => {
    resolved = true;
  });
  await settle();
  return resolved;
}

test("no WebGPU: the lease throws NoWebGpuError, reported once, never ready", async () => {
  const errors: unknown[] = [];
  const attached = attach({
    errors,
    gpu: fakeGpu(async () => {
      throw new NoWebGpuError();
    }),
  });
  assert.equal(await resolvesSoon(attached.ready), false, "a failed figure is never ready");
  assert.equal(errors.length, 1, "reported exactly once");
  assert.ok(errors[0] instanceof NoWebGpuError);
  assert.equal(attached.runtime, undefined);
  assert.equal(rafState.pending.size, 0, "no loop runs");
  attached.teardown();
  assert.equal(errors.length, 1, "teardown does not report again");
});

test("no navigator.gpu and no stand-in device: the shared lease reports NoWebGpuError once", async () => {
  const errors: unknown[] = [];
  const attached = attach({ errors });
  await settle();
  assert.equal(errors.length, 1, "reported exactly once");
  assert.ok(errors[0] instanceof NoWebGpuError);
  assert.equal(attached.runtime, undefined);
  attached.teardown();
});

test("mountFigure reports NoWebGpuError once and still builds its shell", async () => {
  const errors: unknown[] = [];
  const mount = new FakeElement("div");
  const teardown = mountFigure(asHTMLElement(mount), {
    module: makeModule().module,
    onError: (e) => errors.push(e),
    gpu: fakeGpu(async () => {
      throw new NoWebGpuError();
    }),
  });
  await settle();
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof NoWebGpuError);
  const container = mount.children[0];
  assert.ok(container?.find((el) => el.tagName === "canvas") !== null, "the shell is there");
  assert.equal(container?.find((el) => el.className === "dapple-params") ?? null, null, "the panel waits for a runtime that never comes");
  teardown();
  assert.equal(mount.children.length, 0);
});

test("no adapter: NoGpuAdapterError reported once", async () => {
  const errors: unknown[] = [];
  const attached = attach({
    errors,
    gpu: fakeGpu(async () => {
      throw new NoGpuAdapterError({ browser: true });
    }),
  });
  assert.equal(await resolvesSoon(attached.ready), false);
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof NoGpuAdapterError);
  attached.teardown();
});

test("a canvas with no webgpu context: SketchMountError once, and the lease is released", async () => {
  const errors: unknown[] = [];
  const canvas = new FakeElement("canvas");
  canvas.getContext = () => null;
  const lease = fakeLease();
  const attached = attach({ errors, canvas, gpu: fakeGpu(async () => lease) });
  assert.equal(await resolvesSoon(attached.ready), false);
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof SketchMountError);
  assert.equal(lease.released, true, "the device goes back");
  assert.equal(rafState.pending.size, 0);
  attached.teardown();
});

test("a bad module still throws from mountFigure at once, and mounts nothing", () => {
  const mount = new FakeElement("div");
  assert.throws(() => mountFigure(asHTMLElement(mount), { module: 42, gpu: fakeGpu() }), SketchMountError);
  assert.throws(() => mountFigure(asHTMLElement(mount), { module: {}, gpu: fakeGpu() }), (e: unknown) => e instanceof Error && e.name === "CliError");
  assert.equal(mount.children.length, 0);
});

test("a frame that throws reports once, stops the loop and hands the device back", async () => {
  const errors: unknown[] = [];
  const boom = new Error("boom");
  const lease = fakeLease();
  const module = { accepts: { time: "always" }, size: { width: 40, height: 30 }, init: () => ({}), update: () => { throw boom; }, draw: () => null };
  const attached = attach({ errors, module, gpu: fakeGpu(async () => lease) });
  await attached.ready;
  runFrames(5);
  await settle();
  assert.deepEqual(errors, [boom], "once, with the thrown value");
  assert.equal(rafState.pending.size, 0, "the loop stopped");
  assert.equal(lease.released, true, "the failed figure hands the device back");
  attached.teardown();
});

test("teardown before ready releases the lease when it arrives, and ready never resolves", async () => {
  const errors: unknown[] = [];
  let arrive: (lease: GpuLease) => void = () => {};
  const pending = new Promise<GpuLease>((resolve) => {
    arrive = resolve;
  });
  const lease: FakeLease = fakeLease();
  const attached = attach({ errors, gpu: fakeGpu(() => pending) });
  await settle();
  assert.equal(attached.runtime, undefined, "waiting for the device");
  attached.teardown();
  arrive(lease);
  assert.equal(await resolvesSoon(attached.ready), false, "never ready after teardown");
  assert.equal(lease.released, true, "the late lease is handed back");
  assert.equal(attached.runtime, undefined);
  assert.equal(rafState.pending.size, 0, "nothing runs");
  assert.deepEqual(errors, [], "a teardown is not a failure");
});

// Review fixes (scene core chunk 6).

test("teardown from a callback during starting image releases the lease, and ready never resolves", async () => {
  const errors: unknown[] = [];
  const lease = fakeLease();
  const canvas = new FakeElement("canvas");
  canvas.width = 120;
  canvas.height = 90;
  const placing = { ...makeModule().module, draw: () => null };
  const attached: ReturnType<typeof attachFigure> = attachFigure(asHTMLCanvas(canvas), {
    module: asPlaygroundModule(placing),
    seed: 1,
    paused: false,
    onCompletedTicks: () => {},
    onError: (e) => errors.push(e),
    // The first draw's placements arrive inside the start; the host tears down there.
    onPlace: () => attached.teardown(),
    gpu: fakeGpu(async () => lease),
  });
  assert.equal(await resolvesSoon(attached.ready), false);
  assert.equal(lease.released, true);
  assert.equal(attached.runtime, undefined);
  assert.deepEqual(errors, []);
});

test("a device lost and not recreated reaches onError once; the figure stays retryable", async () => {
  const errors: unknown[] = [];
  const first = fakeLease();
  let opens = 0;
  const gpu = fakeGpu(async () => {
    opens++;
    if (opens === 1) return first;
    if (opens === 2) throw new NoGpuAdapterError({ browser: true });
    return fakeLease();
  });
  let figure: { setOnScreen: (on: boolean) => Promise<void> } | undefined;
  const canvas = new FakeElement("canvas");
  const attached = attachFigure(asHTMLCanvas(canvas), {
    module: asPlaygroundModule(makeModule().module),
    seed: 1,
    paused: false,
    onCompletedTicks: () => {},
    onError: (e) => errors.push(e),
    onNotice: () => {},
    inspect: (f) => {
      figure = f;
    },
    gpu,
  });
  await attached.ready;
  first.lose();
  await figure?.setOnScreen(true);
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof NoGpuAdapterError);
  await figure?.setOnScreen(true);
  assert.equal(opens, 3, "waking again tries a third device");
  assert.equal(errors.length, 1, "reported once");
  attached.teardown();
});

test("a first frame that fails to draw is reported once, and ready never resolves", async () => {
  const errors: unknown[] = [];
  const lease = fakeLease();
  const attached = attach({ errors, gpu: fakeGpu(async () => lease, async () => Promise.reject(new Error("GPU fault"))) });
  assert.equal(await resolvesSoon(attached.ready), false);
  assert.equal(errors.length, 1);
  assert.match(String(errors[0]), /GPU fault/);
  assert.equal(lease.released, true);
});

test("a device lost during starting image keeps the figure: ready waits, a retry draws it, and ready resolves", async () => {
  const errors: unknown[] = [];
  const notices: (string | undefined)[] = [];
  const leases: FakeLease[] = [];
  let fail: () => void = () => {};
  let presents = 0;
  const present = (): Promise<void> => (presents++ === 0 ? new Promise((_resolve, reject) => (fail = () => reject(new Error("device lost")))) : Promise.resolve());
  const gpu = fakeGpu(async () => {
    const lease = fakeLease();
    leases.push(lease);
    return lease;
  }, present);
  let figure: SceneFigure | undefined;
  const canvas = new FakeElement("canvas");
  const attached = attachFigure(asHTMLCanvas(canvas), { module: asPlaygroundModule(makeModule().module), seed: 1, paused: false, onCompletedTicks: () => {}, onError: (e) => errors.push(e), onNotice: (m) => notices.push(m), inspect: (f) => (figure = f), gpu });
  await settle();
  leases[0]?.lose();
  fail();
  assert.equal(await resolvesSoon(attached.ready), false);
  assert.deepEqual(errors, [], "a loss is not a failure");
  assert.match(notices.at(-1) ?? "", /device was lost/);
  assert.equal(attached.runtime, undefined);
  await figure?.setOnScreen(true);
  assert.equal(await resolvesSoon(attached.ready), true, "the retry's frame resolves ready");
  assert.equal(notices.at(-1), undefined, "the notice clears");
  assert.equal(leases.length, 2);
  attached.teardown();
});

test("teardown while starting image is still drawing stops the loop at once", async () => {
  const errors: unknown[] = [];
  const lease = fakeLease();
  let finish: () => void = () => {};
  const held = (): Promise<void> => new Promise((resolve) => (finish = resolve));
  const { module, counters } = makeModule();
  const attached = attach({ errors, module, gpu: fakeGpu(async () => lease, held) });
  await settle();
  const before = counters.draws;
  attached.teardown();
  runFrames(5);
  assert.equal(counters.draws, before, "no frame after teardown");
  finish();
  assert.equal(await resolvesSoon(attached.ready), false);
  assert.equal(lease.released, true);
  assert.deepEqual(errors, []);
});

test("a starting image that finishes after its device was lost does not count; the retry's frame resolves ready", async () => {
  const leases: FakeLease[] = [];
  let finish: () => void = () => {};
  let presents = 0;
  const present = (): Promise<void> => (presents++ === 0 ? new Promise((resolve) => (finish = resolve)) : Promise.resolve());
  const gpu = fakeGpu(async () => {
    const lease = fakeLease();
    leases.push(lease);
    return lease;
  }, present);
  let figure: SceneFigure | undefined;
  const attached = attachFigure(asHTMLCanvas(new FakeElement("canvas")), { module: asPlaygroundModule(makeModule().module), seed: 1, paused: false, onCompletedTicks: () => {}, inspect: (f) => (figure = f), gpu });
  await settle();
  leases[0]?.lose();
  finish();
  assert.equal(await resolvesSoon(attached.ready), false, "the lost device's frame is not on screen");
  await figure?.setOnScreen(true);
  assert.equal(await resolvesSoon(attached.ready), true);
  attached.teardown();
});

test("a replacement device lost as it opens leaves the figure lost and retryable; the next retry's frame resolves ready", async () => {
  const leases: FakeLease[] = [];
  const notices: (string | undefined)[] = [];
  let fail: () => void = () => {};
  let presents = 0;
  const present = (): Promise<void> => (presents++ === 0 ? new Promise((_resolve, reject) => (fail = () => reject(new Error("device lost")))) : Promise.resolve());
  const gpu = fakeGpu(async () => {
    const lease = fakeLease();
    leases.push(lease);
    // The second device is lost the moment the surface listens.
    if (leases.length === 2) {
      return {
        ...lease,
        onLost: (l: (info: GPUDeviceLostInfo) => void) => {
          lease.onLost(l);
          queueMicrotask(() => lease.lose());
        },
      };
    }
    return lease;
  }, present);
  let figure: SceneFigure | undefined;
  const attached = attachFigure(asHTMLCanvas(new FakeElement("canvas")), { module: asPlaygroundModule(makeModule().module), seed: 1, paused: false, onCompletedTicks: () => {}, onNotice: (m) => notices.push(m), inspect: (f) => (figure = f), gpu });
  await settle();
  leases[0]?.lose();
  fail();
  await settle();
  await figure?.setOnScreen(true);
  assert.equal(await resolvesSoon(attached.ready), false);
  assert.match(notices.at(-1) ?? "", /device was lost/, "the notice stays");
  await figure?.setOnScreen(true);
  assert.equal(await resolvesSoon(attached.ready), true);
  assert.equal(leases.length, 3);
  attached.teardown();
});
