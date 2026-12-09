// Client-render tests for <SketchFigure> — the pieces that only manifest once
// the creation effect actually runs (which SSR never does). Uses linkedom for a
// real-enough DOM plus a fake rAF; node --test isolates these globals to this
// file's process (the SSR test still asserts a DOM-free env in its own process).
import assert from "node:assert/strict";
import { test } from "node:test";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { SketchFigure } from "../src/react/SketchFigure/figure/view.js";
import { fakeGpu, settle } from "./fake-dom.js";

// ── DOM + rAF harness ─────────────────────────────────────────────────

const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
const raf: Array<(now: number) => void> = [];
Object.assign(globalThis, {
  window,
  document,
  HTMLCanvasElement: window.HTMLCanvasElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (now: number) => void): number => raf.push(cb),
  cancelAnimationFrame: (id: number): void => {
    // Match the array-index handle push() returns (1-based); clear the slot.
    delete raf[id - 1];
  },
});
// A WebGPU context stand-in so the figure starts (linkedom has none); the device is a stand-in too (`fakeGpu`).
Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
  configurable: true,
  value: (kind: string) => (kind === "webgpu" ? { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) } : null),
});

/** Fire the currently-queued rAF callbacks once, 17 virtual ms apart per call. */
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

async function mountInto(element: React.ReactElement): Promise<{ root: Root; host: Element }> {
  const host = document.createElement("div");
  document.body.append(host);
  let root!: Root;
  act(() => {
    root = createRoot(asContainer(host));
  });
  await renderSettled(root, element);
  return { root, host };
}

/** Render, then let the figure's lazy import and device lease resolve, inside act. */
async function renderSettled(root: Root, element: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
    await settle();
  });
}

const gpu = fakeGpu();

// ── finding 1: identity keyed on sub-references, not the wrapper ──────

// Module-scope sketch functions: an inline `module={{…}}` literal rebuilt from
// these on every render carries new WRAPPER identity but stable sub-identities.
const update = (m: unknown): unknown => m;
const draw = (): null => null;
// A stable module-scope params reference — the documented contract is that
// `params` is keyed by reference too, so it must be stable to stay stable.
const params = {};
let inits = 0;
const countingInit = (): { t: number } => {
  inits += 1;
  return { t: 0 };
};

test("an inline module literal (stable sub-refs) does NOT reset the sketch on parent re-render", async () => {
  inits = 0;
  const { root } = await mountInto(React.createElement(SketchFigure, { module: { init: countingInit, update, draw, params }, gpu }));
  assert.equal(inits, 1, "the sketch initialized once at mount");
  // Re-render with a brand-new wrapper object built from the SAME sub-references.
  await renderSettled(root, React.createElement(SketchFigure, { module: { init: countingInit, update, draw, params }, gpu }));
  assert.equal(inits, 1, "no re-init: the runtime was not torn down and recreated (no frame-0 reset / reseed)");
  act(() => {
    root.unmount();
  });
});

test("a genuinely new update function still restarts the sketch (keying stays correct)", async () => {
  inits = 0;
  const { root } = await mountInto(React.createElement(SketchFigure, { module: { init: countingInit, update, draw, params }, gpu }));
  assert.equal(inits, 1, "initialized once");
  // Only the update reference changes — a real identity change must recreate.
  await renderSettled(root, React.createElement(SketchFigure, { module: { init: countingInit, update: (m: unknown) => m, draw, params }, gpu }));
  assert.equal(inits, 2, "the runtime was recreated when a sub-identity genuinely changed");
  act(() => {
    root.unmount();
  });
});

// ── finding 2: a throwing frame renders the inline error box ──────────

class BoomError extends Error {
  name = "BoomError";
  constructor() {
    super("kaboom sketch failure");
  }
}

test("a throwing update surfaces a small inline error box and stops the loop", async () => {
  const throwingUpdate = (): unknown => {
    throw new BoomError();
  };
  const { root, host } = await mountInto(
    React.createElement(SketchFigure, { module: { init: () => ({ t: 0 }), update: throwingUpdate, draw, params: {} }, showControls: false, gpu }),
  );
  assert.equal(host.querySelector(".dapple-error"), null, "no error box before the first throwing frame");
  act(() => {
    pumpFrames(4); // frame 1 sets the baseline; frame 2 folds the throwing tick
  });
  const box = host.querySelector(".dapple-error");
  assert.ok(box !== null, "an inline .dapple-error box renders after the throw");
  assert.match(box.textContent ?? "", /kaboom/, "the error message is shown");
  assert.equal(host.querySelector('[role="alert"]'), box, "the error box is an alert landmark");
  act(() => {
    root.unmount();
  });
});

// ── a text param's box follows a value set from outside ──────────────
const textParams = { answer: { type: "text", default: "" } } as const;

test("a controlled text param's box shows a new value the host sets", async () => {
  const render = (answer: string): React.ReactElement =>
    React.createElement(SketchFigure, { module: { init: countingInit, update, draw, params: textParams }, params: { answer }, showControls: true, gpu });
  const { root, host } = await mountInto(render("H2O"));
  const shown = (): string | null => host.querySelector("input.dapple-text")?.getAttribute("value") ?? null;
  assert.equal(shown(), "H2O");
  await act(async () => {
    root.render(render("CO2"));
    await settle();
    pumpFrames(2);
  });
  assert.equal(shown(), "CO2", "a value that is not an echo of typing replaces the draft");
  act(() => {
    root.unmount();
  });
});

// ── the control panel: triggers as one row of buttons ─────────────────

const triggerRows = { measure: { type: "trigger", label: "Measure next wavelength" }, reset: { type: "trigger", label: "Start over" } } as const;
const splitRows = { measure: { type: "trigger" }, speed: { type: "number", default: 1, min: 0, max: 2 }, reset: { type: "trigger" } } as const;

test("neighboring triggers share one button row; a slider between them splits the row", async () => {
  const rowsOf = async (decl: typeof triggerRows | typeof splitRows): Promise<string[][]> => {
    const { root, host } = await mountInto(React.createElement(SketchFigure, { module: { init: countingInit, update, draw, params: decl }, showControls: true, gpu }));
    const rows = [...host.querySelectorAll(".dapple-trigger-row")].map((row) => [...row.querySelectorAll("button")].map((b) => b.textContent));
    act(() => {
      root.unmount();
    });
    return rows;
  };
  assert.deepEqual(await rowsOf(triggerRows), [["Measure next wavelength", "Start over"]], "two neighboring triggers: one row, in declaration order");
  assert.equal((await rowsOf(splitRows)).length, 2, "a slider between two triggers keeps declaration order: two rows");
});
