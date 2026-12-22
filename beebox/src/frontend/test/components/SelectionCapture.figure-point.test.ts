// Select mode on a figure (plan:figure-point-select): a press on the drawing
// attaches the figure card, the point, the drawing under it, where the figure is
// embedded and its state at the press, and the figure never hears the press. A
// control beside the drawing keeps working. The figure's native listeners are
// real here; its dapple handle is a stand-in.
import { mount } from "../helpers/dom-harness.js";
import { createElement as h } from "react";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { uuid } from "@ianbicking/tap-check/check";
import { SelectionCapture, type CapturedSelection } from "../../src/components/SelectionCapture.js";
import { registerFigure, type DappleMount, type MountedFigure } from "../../src/lib/figure-point/registry.js";

const HOST = "/_content/courses/Tides.doc.card";
const CARD = "/_content/figures/Orbit.figure.card";

/** A figure 640×400 whose canvas is `#drawing`, two units to a pixel across; `tick` moves on as a playing figure's does. */
function fakeMount(drawing: Element, inputs: object[] | undefined): { mounted: DappleMount; clock: { tick: number } } {
  const clock = { tick: 240 };
  return {
    clock,
    mounted: {
      ownModule: false,
      handle: {
        accepts: { time: "always" }, seed: 42, paused: false, params: { speed: 2 },
        pointAt: (event) => clicked.on === drawing ? { x: 300 + 2 * (event.clientX - 300), y: event.clientY, width: 640, height: 400, targets: ["moon", "planets"] } : undefined,
        recording: () => ({ seed: 42, tick: clock.tick, at: clock.tick, exact: true, params: { speed: 1 }, inputs: inputs ?? [{ tick: 3, type: "param", name: "speed", value: 2 }] }),
      },
    },
  };
}
/** Which element the event in progress is on: happy-dom has no layout to ask. */
const clicked: { on: Element | null } = { on: null };

interface Setup { runtime?: string; mounted?: boolean; host?: MountedFigure["host"]; source?: string | null; inputs?: object[] }

async function setup(t: Test, a: Setup) {
  const captured: CapturedSelection[] = [];
  const heard: string[] = [];
  const view = await mount(h(SelectionCapture, {
    source: a.source === undefined ? HOST : a.source, pointMode: true, onCapture: (s) => { captured.push(s); },
    children: h("div", null, h("h2", { id: "eclipses" }, "Eclipses"), h("p", null, "Click the moon."), h("div", { id: "figure" }, h("canvas", { id: "drawing" }), h("button", { id: "play", type: "button" }, "Play"))),
  }));
  t.teardown(() => view.unmount());
  const get = (id: string): HTMLElement => {
    const el = view.container.querySelector<HTMLElement>(`#${id}`);
    if (el === null) throw new Error(`${id} missing`);
    return el;
  };
  const figure = get("figure");
  figure.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 640, height: 400 });
  // A figure without a dapple handle is measured in its picture, here narrower than its box.
  get("drawing").getBoundingClientRect = () => DOMRect.fromRect({ x: 100, y: 50, width: 300, height: 300 });
  for (const type of ["pointerdown", "pointermove", "pointerup", "mousedown", "mouseup", "click"]) {
    for (const id of ["drawing", "play"]) get(id).addEventListener(type, () => { heard.push(`${id} ${type}`); });
  }
  const { mounted, clock } = fakeMount(get("drawing"), a.inputs);
  t.teardown(registerFigure(figure, { card: CARD, name: "Orbit", embed: "speed=2", host: "host" in a ? a.host : HOST, runtime: a.runtime ?? "dapple", mounts: a.mounted === false ? [] : [mounted] }));
  const press = async (id: string, options?: { pointerType?: string; between?: () => void; release?: string }): Promise<boolean> => {
    const up = options?.release === undefined ? get(id) : get(options.release);
    const el = get(id);
    clicked.on = up;
    const at = { bubbles: true, cancelable: true, clientX: 300, clientY: 200 };
    const mousedown = new MouseEvent("mousedown", at);
    await view.act(() => {
      el.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: options?.pointerType ?? "mouse", buttons: 1 }));
      el.dispatchEvent(mousedown);
      options?.between?.();
      up.dispatchEvent(new PointerEvent("pointerup", at));
      up.dispatchEvent(new MouseEvent("mouseup", at));
      up.dispatchEvent(new MouseEvent("click", at));
    });
    return mousedown.defaultPrevented;
  };
  return { captured, heard, press, clock, view, figure };
}

const HOST_POS = "heading: Eclipses (#eclipses)";

void test("A press attaches the state at the press, and the figure hears none of it", async (t) => {
  const { captured, heard, press, clock } = await setup(t, {});
  // The figure plays on between the press and the click.
  t.check(await press("drawing", { between: () => { clock.tick = 245; } }), true);
  t.check(heard, []);
  t.check(captured, [{
    ref: CARD, text: "Point in Orbit, on moon", position: "point 300,200 in a 640×400 figure; on moon, inside planets",
    figure: {
      x: 300, y: 200, width: 640, height: 400, tapError: null, targets: ["moon", "planets"], embed: "speed=2",
      host: { ref: HOST, position: HOST_POS },
      state: "tick 240, playing; speed=2; seed 42", stateFile: `_tmp/chat/${captured[0]?.save?.id ?? "none"}/figure-state.json`,
    },
    save: {
      id: uuid(),
      state: { version: 1, card: CARD, embed: "speed=2", point: { x: 300, y: 200 }, recording: { seed: 42, at: 240, exact: true, params: { speed: 1 }, inputs: [{ tick: 3, type: "param", name: "speed", value: 2 }] } },
    },
  }]);
});

void test("A control beside the drawing works and attaches nothing", async (t) => {
  const { captured, heard, press } = await setup(t, {});
  await press("play");
  t.check(heard, ["play pointerdown", "play mousedown", "play pointerup", "play mouseup", "play click"]);
  t.check(captured, []);
});

// Pressing on the drawing and letting go elsewhere is how a person backs out.
void test("A press let go outside the drawing attaches nothing", async (t) => {
  const { captured, press } = await setup(t, {});
  await press("drawing", { release: "eclipses" });
  // Over a control, the click lands on what holds both: the figure.
  await press("drawing", { release: "figure" });
  t.check(captured, []);
});

// A finger is less exact than a mouse, so the agent is told by how much, in the figure's units.
void test("One touch tap attaches the point, with how far off it may be", async (t) => {
  const { captured, heard, press } = await setup(t, {});
  await press("drawing", { pointerType: "touch" });
  t.check(captured.map((c) => [c.text, c.position]), [["Point in Orbit, on moon", "point 300,200 in a 640×400 figure (a finger tap: may be off by about 44); on moon, inside planets"]]);
  t.check(heard, []);
});

// The point is attached either way, with the reason in the state line and nothing to save.
void test("A figure that is not dapple, not running, or recorded too long says so", async (t) => {
  const said = async (options: Setup) => {
    const { captured, press } = await setup(t, options);
    await press("drawing");
    return captured.map((c) => ({ position: c.position, state: c.figure?.state, stateFile: c.figure?.stateFile, save: c.save }));
  };
  t.check(await said({ runtime: "three", mounted: false }), [{ position: "point 200,150 in a 300×300 figure", state: "state not recorded: only dapple figures can be rendered again (this one is three)", stateFile: null, save: undefined }]);
  t.check(await said({ mounted: false }), [{ position: "point 200,150 in a 300×300 figure", state: "state not recorded: the figure was not running", stateFile: null, save: undefined }]);
  t.check(await said({ inputs: [{ type: "text", text: "x".repeat(2 * 1024 * 1024) }] }), [{
    position: "point 300,200 in a 640×400 figure; on moon, inside planets",
    state: "tick 240, playing; speed=2; seed 42; cannot be rendered again: the recording of what was done to the figure is too long to keep (2,048 KB)", stateFile: null, save: undefined,
  }]);
});

void test("The host is null for a figure on its own, and has a null ref in a chat reply", async (t) => {
  const alone = await setup(t, { host: undefined, source: CARD });
  await alone.press("drawing");
  t.check(alone.captured[0]?.figure?.host, null);
  const chat = await setup(t, { host: null, source: null });
  await chat.press("drawing");
  t.check(chat.captured[0]?.figure?.host, { ref: null, position: "chat transcript" });
});
