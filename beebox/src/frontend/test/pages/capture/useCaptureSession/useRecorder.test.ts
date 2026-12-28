// # The microphone never records after the person has left
//
// Opening one can wait on a permission prompt. A second press, Done, or leaving
// the page can come first.

// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../../helpers/dom-harness.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createElement as h } from "react";
import { useRecorder } from "../../../../src/pages/capture/useCaptureSession/useRecorder.js";

const prompts: (() => void)[] = [];
let live = 0;
Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
  getUserMedia: () => new Promise((resolve) => {
    prompts.push(() => {
      live++;
      resolve({ getTracks: () => [{ stop: () => { live--; } }] });
    });
  }),
} });
class FakeMediaRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["tail"]) });
  }
}
Object.defineProperty(globalThis, "MediaRecorder", { configurable: true, value: FakeMediaRecorder });

async function page() {
  const held: { recorder?: ReturnType<typeof useRecorder> } = {};
  function Page() {
    held.recorder = useRecorder();
    return null;
  }
  const view = await mount(h(Page));
  const { recorder } = held;
  if (recorder === undefined) throw new Error("not mounted");
  return { view, recorder };
}

const chunks: string[] = [];
const onChunk = () => { chunks.push("chunk"); };

void test("leaving or Done while the prompt is open: nothing records, nothing is uploaded", async (t) => {
  const left = await page();
  const first = left.recorder.start(null, onChunk);
  await left.view.unmount();
  prompts.pop()?.();
  t.check(await first, null);

  const done = await page();
  const second = done.recorder.start(null, onChunk);
  done.recorder.allow(false);
  prompts.pop()?.();
  t.check(await second, null);
  await done.view.unmount();
  t.check({ live, chunks }, { live: 0, chunks: [] });
});

void test("a second press while the prompt is open does nothing, and leaving stops the recorder", async (t) => {
  const { view, recorder } = await page();
  const first = recorder.start(null, onChunk);
  t.check(await recorder.start(null, onChunk), null);
  prompts.pop()?.();
  t.check(await first, { savedMissing: false });
  t.check({ live, prompts: prompts.length }, { live: 1, prompts: 0 });
  await view.unmount();
  t.check(live, 0);
});
