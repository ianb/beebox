// # A touch that lands a swipe still in flight
//
// A committed swipe changes image only when its animation ends. A touch before
// that ends it early and moves the strip back by one image. Animations get a
// frame only in `settle`: a busy phone draws none between quick flicks.

import "../../helpers/dom-globals.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { LightboxGestureController } from "../../../src/lib/lightbox-gesture-controller/controller.js";

const WIDTH = 400;
/** One image and the gap after it: how far off center each neighbor sits. */
const PITCH = 432;

let clock = 0;
let frames = new Map<number, (time: number) => void>();
let frameId = 0;
performance.now = () => clock;
globalThis.requestAnimationFrame = (run) => { frames.set(++frameId, run); return frameId; };
globalThis.cancelAnimationFrame = (id) => { frames.delete(id); };

/** Draw frames until every animation has ended. */
function settle(): void {
  while (frames.size > 0) {
    const due = frames;
    frames = new Map();
    clock += 16;
    for (const run of due.values()) run(clock);
  }
}

function setup() {
  const root = document.createElement("div");
  const backdrop = document.createElement("button");
  const figure = document.createElement("figure");
  const wrapper = document.createElement("div");
  const img = document.createElement("img");
  const caption = document.createElement("figcaption");
  wrapper.append(img);
  figure.append(wrapper, caption);
  root.append(backdrop, figure);
  document.body.append(root);
  Object.defineProperty(root, "clientWidth", { value: WIDTH });
  wrapper.setPointerCapture = () => {};
  wrapper.releasePointerCapture = () => {};
  const steps: number[] = [];
  const controller: LightboxGestureController = new LightboxGestureController({
    elements: { root, figure, wrapper, img, backdrop, peers: () => null },
    onClose: () => {},
    onNavigate: (step) => { steps.push(step); controller.reset(); },
    canSwipe: () => true,
  });
  controller.attach();
  let pointerId = 0;
  let time = 0;
  const send = (type: string, { target, x }: { target: Element; x: number }) => {
    const event = new PointerEvent(type, { pointerId, clientX: x, clientY: 0, bubbles: true, cancelable: true });
    Object.defineProperty(event, "timeStamp", { value: time });
    target.dispatchEvent(event);
  };
  return {
    steps, caption,
    stripX: () => Number(/translate3d\((-?[\d.]+)px/.exec(figure.style.transform)?.[1] ?? 0),
    tap: (target: Element) => { pointerId++; time += 100; send("pointerdown", { target, x: 0 }); },
    /** A quick drag by `dx`; returns where the strip stood when the finger went down. */
    flick(dx: number): number {
      pointerId++;
      time += 100;
      send("pointerdown", { target: wrapper, x: 0 });
      const from = this.stripX();
      for (const part of [0.25, 0.5, 0.75, 1]) {
        time += 10;
        send("pointermove", { target: wrapper, x: dx * part });
      }
      send("pointerup", { target: wrapper, x: dx });
      return from;
    },
  };
}

void test("quick flicks never move the strip past the one image drawn on each side", async (t) => {
  const lightbox = setup();
  const starts = [1, 2, 3, 4].map(() => lightbox.flick(-90));
  // A swipe counts from the move that starts it, 22.5 px in. Unbounded, the
  // third and fourth would stand further out each time.
  t.check(starts, [0, PITCH - 67.5, PITCH, PITCH]);
  t.check(lightbox.steps, [1, 1, 1]);
});

// The caption takes the touch, so no gesture follows it to clear the strip's place.
void test("after a touch on the caption ends a swipe, the next swipe goes the way of the finger", async (t) => {
  const lightbox = setup();
  lightbox.flick(-90);
  lightbox.tap(lightbox.caption);
  settle();
  t.check([lightbox.steps, lightbox.stripX()], [[1], 0]);
  lightbox.flick(90);
  settle();
  t.check(lightbox.steps, [1, -1]);
});
