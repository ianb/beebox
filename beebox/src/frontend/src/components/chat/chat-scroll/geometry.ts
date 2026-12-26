/** Measured geometry of the chat scroller, and what a change in it means. */

import { anchorOffset, type Anchor } from "./anchor";

/** The geometry as of the last measure. A box resize keeps it until reconcile:
 *  the browser's clamp can dispatch scroll before ResizeObserver. */
export interface Settled { scrollTop: number; scrollHeight: number; offsetWidth: number; clientHeight: number; fromBottom: number }

export const NOT_LAID_OUT: Settled = { scrollTop: 0, scrollHeight: 0, offsetWidth: 0, clientHeight: 0, fromBottom: 0 };

export function settled(el: HTMLDivElement, fromBottom: number): Settled {
  return { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, offsetWidth: el.offsetWidth, clientHeight: el.clientHeight, fromBottom };
}

/** False while the transcript is `display: none`: a card has the whole screen
 *  (always so on a phone). Every measure is then 0, and none of them is news. */
export function laidOut(el: HTMLDivElement): boolean {
  return el.getClientRects().length > 0;
}

/** The scroller box resized. Width is the border box: a classic scrollbar
 *  appearing as content first overflows narrows clientWidth, but that is
 *  content growth, not a pane opening, and must not hold the bottom. */
export function boxChanged(el: HTMLDivElement, prev: Settled): boolean {
  return el.offsetWidth !== prev.offsetWidth || el.clientHeight !== prev.clientHeight;
}

/** Where an anchor write starts. After a box resize clamped scrollTop to the
 *  new maximum, the settled position; otherwise the live one, so a user
 *  scroll whose event has not arrived yet is not undone. */
export function anchorBase(el: HTMLDivElement, prev: Settled): number {
  const clamped = el.scrollTop >= el.scrollHeight - el.clientHeight - 1;
  return boxChanged(el, prev) && clamped ? prev.scrollTop : el.scrollTop;
}

export function anchorChange({ anchor, el, prepend }: { anchor: Anchor | null; el: HTMLDivElement; prepend: boolean }): { live: number | null; anchorDelta: number } {
  const live = prepend ? null : anchorOffset(anchor, el);
  return { live, anchorDelta: anchor && live !== null ? live - anchor.top : 0 };
}
