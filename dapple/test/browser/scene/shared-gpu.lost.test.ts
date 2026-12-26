// A device lost after a figure leased it and before the figure listens (it is
// still loading): the figure hears the loss when it listens. The browser's GPU
// is a stand-in whose devices are lost on demand. Its own file: the shared
// device is module state.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { leaseGpu } from "../../../src/browser/scene/shared-gpu.js";

const lose: (() => void)[] = [];
const requestAdapter = async (): Promise<object> => ({
  features: new Set<string>(),
  info: { vendor: "stand-in", architecture: "", description: "" },
  requestDevice: async () => {
    let end: (info: object) => void = () => {};
    const lost = new Promise<object>((resolve) => (end = resolve));
    lose.push(() => end({ reason: "unknown", message: "driver reset" }));
    return { lost, destroy: () => end({ reason: "destroyed", message: "" }) };
  },
});
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { gpu: { requestAdapter } } });
Object.assign(globalThis, {
  OffscreenCanvas: class {
    getContext(): object {
      return {};
    }
  },
});

const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test("a lease that starts listening after its device was lost hears the loss once, after the call returns", async (t: TestContext) => {
  const warn = t.mock.method(console, "warn", () => {});
  const [early, late, gone, twice] = [await leaseGpu(), await leaseGpu(), await leaseGpu(), await leaseGpu()];
  const heard: string[] = [];
  early.onLost((info) => heard.push(`early ${info.message}`));
  lose[0]?.();
  await turn();
  assert.deepEqual(heard, ["early driver reset"]);

  late.onLost((info) => heard.push(`late ${info.message}`));
  assert.equal(heard.length, 1, "not during the call: the caller is not ready for it");
  gone.onLost(() => heard.push("gone"));
  gone.release();
  twice.onLost(() => heard.push("replaced"));
  const second = (info: GPUDeviceLostInfo): void => void heard.push(`second ${info.message}`);
  twice.onLost(second);
  twice.onLost(second);
  await turn();
  assert.deepEqual(heard, ["early driver reset", "late driver reset", "second driver reset"], "a released lease and a replaced listener hear nothing");
  assert.equal(warn.mock.callCount(), 1);

  // The next lease opens a new device, whose own release is not a loss.
  const next = await leaseGpu();
  assert.notEqual(next.gpu, late.gpu);
  next.onLost(() => heard.push("next"));
  for (const l of [early, late, twice, next]) l.release();
  await turn();
  assert.equal(heard.length, 3);
});
