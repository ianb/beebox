// # Two quick swipes move the lightbox two images
//
// A committed swipe slides the image off-screen and changed the index only when
// the slide ended. A touch during the slide canceled it, so quick flicks moved
// one image or none (issue 2026-07-31-lightbox-swipe-cannot-page-rapidly). A
// touch during the slide now finishes it at once and starts the next swipe.
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../helpers/dom-harness.js";
import { createElement as h, useState } from "react";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { ImageLightbox, type LightboxImage } from "../../src/components/ImageLightbox.js";

const WIDTH = 400;
const images: LightboxImage[] = ["A", "B", "C", "D"].map((alt) => ({ src: `/${alt}.png`, alt }));

/** An open lightbox on the first image, in a viewport 400 px wide where animation frames never run. */
async function openLightbox(t: Test) {
  const frames = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 0;
  const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => WIDTH });
  const events: string[] = [];
  function Host() {
    const [index, setIndex] = useState(0);
    return h(ImageLightbox, { images, index, onIndexChange: setIndex, onClose: () => events.push("close") });
  }
  const view = await mount(h(Host));
  t.teardown(async () => {
    await view.unmount();
    globalThis.requestAnimationFrame = frames;
    if (width !== undefined) Object.defineProperty(HTMLElement.prototype, "clientWidth", width);
  });
  const find = (selector: string): Element => {
    const el = document.querySelector(selector);
    if (el === null) throw new Error(`no ${selector}`);
    return el;
  };
  const wrapper = () => find("figure > div");
  let time = 0;
  const pointer = (type: string, { on, x }: { on: Element; x: number }) => {
    const event = new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 200, bubbles: true, cancelable: true });
    Object.defineProperty(event, "timeStamp", { value: (time += 20) });
    on.dispatchEvent(event);
  };
  return {
    events,
    backdrop: () => find("[aria-label='Close lightbox']"),
    wrapper,
    press: (on: Element, x: number) => view.act(() => pointer("pointerdown", { on, x })),
    /** Touch down on `on`, move by `dx`, and lift. The browser sends captured moves to the image. */
    flick: (on: Element, dx: number) => view.act(() => {
      pointer("pointerdown", { on, x: 200 });
      for (const part of [0.25, 0.6, 1]) pointer("pointermove", { on: wrapper(), x: 200 + dx * part });
      pointer("pointerup", { on: wrapper(), x: 200 + dx });
    }),
    shown: () => find("figure img").getAttribute("alt"),
    offset: () => /translate3d\((-?[\d.]+)px/.exec(find("figure").getAttribute("style") ?? "")?.[1],
  };
}

void test("a flick during the slide finishes it, then moves one more image", async (t) => {
  const box = await openLightbox(t);
  // The slide has not ended, so the first image is still the one on screen.
  await box.flick(box.wrapper(), -120);
  t.check(box.shown(), "A");
  // The arriving image takes no touches, so the finger is on the backdrop.
  await box.flick(box.backdrop(), -120);
  t.check(box.shown(), "B");
  await box.flick(box.backdrop(), -120);
  t.check(box.shown(), "C");
  // A quick flick back returns, though the strip is still to the right of center.
  await box.flick(box.backdrop(), 120);
  t.check(box.shown(), "D");
  await box.press(box.backdrop(), 200);
  t.check({ shown: box.shown(), events: box.events }, { shown: "C", events: [] });
});

// The image that was arriving becomes the current one where it already is: the
// strip stood at -90 (the first 30 px only decide that this is a swipe), and the
// next image is 400 + 32 (the gap) to the right of it.
void test("the picture does not jump when a touch finishes a slide", async (t) => {
  const box = await openLightbox(t);
  await box.flick(box.wrapper(), -120);
  t.check(box.offset(), "-90");
  await box.press(box.backdrop(), 200);
  t.check({ shown: box.shown(), offset: box.offset() }, { shown: "B", offset: "342" });
});
