// Play a perf script into the page as real input: CDP mouse and wheel events
// aimed at canvas points (mapped through the canvas's box as shown), params
// and triggers through the page handle. Events go out on a fixed schedule and
// are not awaited one by one, as a trackpad keeps sending while the page is
// busy; each step waits for its own events before the next begins.
import { CdpError } from "./cdp.js";
import type { Page } from "./cdp.js";
import type { Step } from "./script.js";
import { stepLabel } from "./script.js";

/** The canvas as shown, from the page harness. */
export interface CanvasBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
}

/** Log2 zoom per CSS pixel of Ctrl-wheel delta (browser/keys/wheel.ts). */
const PINCH_RATE = 0.02;
const CTRL = 2;
const EVERY_MS = 16;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)));

function toPage(box: CanvasBox, p: readonly [number, number]): { x: number; y: number } {
  return { x: box.left + (p[0] * box.width) / box.logicalWidth, y: box.top + (p[1] * box.height) / box.logicalHeight };
}

/** Run `send(i)` for i in 0..n−1, spread over `ms`; resolves when every send has. */
async function spread(a: { n: number; ms: number; send: (i: number) => Promise<unknown> }): Promise<void> {
  const start = performance.now();
  const sent: Promise<unknown>[] = [];
  for (let i = 0; i < a.n; i++) {
    await sleep(start + (i * a.ms) / Math.max(1, a.n) - performance.now());
    const sending = a.send(i);
    // Heard now, so a failure while later sends are still being scheduled is not unhandled; Promise.all reports it.
    sending.catch(() => {});
    sent.push(sending);
  }
  await sleep(start + a.ms - performance.now());
  await Promise.all(sent);
}

const mouse = (page: Page, params: { readonly [k: string]: unknown }): Promise<unknown> => page.send("Input.dispatchMouseEvent", params);

/** Events one step sends at most: a minute at one every millisecond. */
const MOST_EVENTS = 60_000;

function count(step: { ms: number; every?: number }): number {
  const n = Math.max(1, Math.round(step.ms / (step.every ?? EVERY_MS)));
  if (!Number.isFinite(n) || n > MOST_EVENTS) throw new CdpError({ detail: `a step of ${String(step.ms)} ms, one event every ${String(step.every ?? EVERY_MS)} ms, would send ${String(n)} events (at most ${String(MOST_EVENTS)})` });
  return n;
}

async function play(a: { page: Page; box: CanvasBox; step: Step }): Promise<void> {
  const { page, box, step } = a;
  switch (step.do) {
    case "idle":
      await sleep(step.ms);
      return;
    case "wheel":
    case "pinch": {
      const at = toPage(box, step.at);
      const n = count(step);
      // A pinch to `scale` is Ctrl-wheel deltaY summing to −log2(scale) / PINCH_RATE.
      const [dx, dy, modifiers] = step.do === "wheel" ? [step.dx / n, step.dy / n, 0] : [0, -Math.log2(step.scale) / PINCH_RATE / n, CTRL];
      await mouse(page, { type: "mouseMoved", ...at });
      await spread({ n, ms: step.ms, send: () => mouse(page, { type: "mouseWheel", ...at, deltaX: dx, deltaY: dy, modifiers }) });
      return;
    }
    case "drag": {
      const n = count(step);
      const from = toPage(box, step.from);
      const to = toPage(box, step.to);
      await mouse(page, { type: "mouseMoved", ...from });
      await mouse(page, { type: "mousePressed", ...from, button: "left", buttons: 1, clickCount: 1 });
      await spread({ n, ms: step.ms, send: (i) => mouse(page, { type: "mouseMoved", x: from.x + ((to.x - from.x) * (i + 1)) / n, y: from.y + ((to.y - from.y) * (i + 1)) / n, button: "left", buttons: 1 }) });
      await mouse(page, { type: "mouseReleased", ...to, button: "left", buttons: 0, clickCount: 1 });
      return;
    }
    case "click": {
      const at = toPage(box, step.at);
      await mouse(page, { type: "mouseMoved", ...at });
      await mouse(page, { type: "mousePressed", ...at, button: "left", buttons: 1, clickCount: 1 });
      await mouse(page, { type: "mouseReleased", ...at, button: "left", buttons: 0, clickCount: 1 });
      await sleep(step.ms ?? 0);
      return;
    }
    case "trigger":
      await page.evaluate(`__canvasLoopPerf.trigger(${JSON.stringify(step.name)})`);
      await sleep(step.ms ?? 0);
      return;
    case "param": {
      const n = step.ms === undefined ? 1 : count({ ms: step.ms, ...(step.every === undefined ? {} : { every: step.every }) });
      const value = (i: number): number | boolean | string => {
        const v = step.values[i % step.values.length] ?? "";
        return typeof v === "string" ? v.replaceAll("{i}", String(i)) : v;
      };
      await spread({ n, ms: step.ms ?? 0, send: (i) => page.evaluate(`__canvasLoopPerf.setParam(${JSON.stringify(step.name)}, ${JSON.stringify(value(i))})`) });
    }
  }
}

/** Play every step, marking each as a phase in the page first. */
export async function playScript(a: { page: Page; box: CanvasBox; steps: readonly Step[] }): Promise<void> {
  for (const [i, step] of a.steps.entries()) {
    await a.page.evaluate(`__canvasLoopPerf.phase(${JSON.stringify(stepLabel(step, i))})`);
    await play({ page: a.page, box: a.box, step });
  }
}
