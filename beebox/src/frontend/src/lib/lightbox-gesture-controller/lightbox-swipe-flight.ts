/**
 * A committed swipe on its way: the strip slides one image along, and only then
 * does the index change. At that point the incoming peer already sits dead
 * center, so the React swap exchanges identical pixels rather than flashing.
 *
 * A touch before the strip lands finishes the flight early ({@link land}), so
 * quick flicks chain. The controller decides when; this owns the flight.
 */

import { SWIPE_GUTTER_PX } from "../lightbox-gesture-math.js";
import { type LightboxRenderTarget } from "./lightbox-render-target.js";

export class LightboxSwipeFlight {
  private readonly render: LightboxRenderTarget;
  private readonly onNavigate: (step: -1 | 1) => void;
  /** The step in flight; its image has not changed yet. */
  private step: -1 | 1 | null = null;
  /** Where the strip stood when the current touch landed a flight. */
  private landedX = 0;
  private resets = 0;

  constructor(render: LightboxRenderTarget, onNavigate: (step: -1 | 1) => void) {
    this.render = render;
    this.onNavigate = onNavigate;
  }

  active(): boolean {
    return this.step !== null;
  }

  /**
   * How far the touch has moved the strip. A touch that landed a flight starts
   * a swipe of its own, so its travel counts from where the strip stood then.
   */
  travel(): number {
    return this.render.getSwipeX() - this.landedX;
  }

  touchEnded(): void {
    this.landedX = 0;
  }

  /** A new image is on screen, and the strip is back at center. */
  reset(): void {
    this.step = null;
    this.landedX = 0;
    this.resets++;
  }

  /** One viewport PLUS the strip gutter: the distance the peers are parked at. */
  private pitch(): number {
    return this.render.getViewportWidth() + SWIPE_GUTTER_PX;
  }

  /**
   * Fly the strip out the way the finger went (step +1 = next = the image
   * leaves to the LEFT), then change image.
   */
  commit(step: -1 | 1, { velocity, onDone }: { velocity: number; onDone: () => void }): void {
    this.step = step;
    this.render.springSwipe({
      to: -step * this.pitch(),
      velocity,
      onDone: () => {
        this.onNavigate(step);
        this.step = null;
        onDone();
      },
    });
  }

  /**
   * Finish the flight now, because a new touch came before it landed. The image
   * changes at once, and the strip is moved back by the one image it advanced,
   * so nothing on screen jumps and the touch takes over from there. Only one
   * image is drawn on each side, so the strip never stands more than one image
   * off center: quick flicks that outrun the frames would leave a blank screen.
   *
   * `onNavigate` changes the image, and so calls {@link reset}, before it
   * returns. When it does not, the image stays and the strip settles back.
   */
  land(): void {
    if (this.step === null) return;
    const { step, resets } = this;
    const x = this.render.getSwipeX();
    this.render.cancelSprings();
    this.step = null;
    this.onNavigate(step);
    if (this.resets === resets) return;
    const pitch = this.pitch();
    this.landedX = Math.max(-pitch, Math.min(pitch, x + step * pitch));
    this.render.setSwipeX(this.landedX);
  }
}
