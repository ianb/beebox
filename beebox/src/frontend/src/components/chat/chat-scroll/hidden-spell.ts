/**
 * The transcript while it has no box, because a card has the whole screen.
 *
 * The controller's geometry (`prevRef`, the anchor) is left as it was, so that
 * showing the transcript again puts the reader back at the same place. Measured
 * while hidden, every distance is 0: that read as "at the bottom", and closing
 * the card threw the reader to the end of the conversation.
 */

import type { MutableRefObject } from "react";
import { anchorChild, type Anchor } from "./anchor";
import { NOT_LAID_OUT, type Settled } from "./geometry";

interface PlaceRefs {
  prevRef: MutableRefObject<Settled>;
  anchorRef: MutableRefObject<Anchor | null>;
}

export class HiddenSpell {
  private spell: { target: Element | null } | null = null;

  active(): boolean {
    return this.spell !== null;
  }

  /** A message was sent, or a link opened one, while hidden: show it on return. */
  showOnReturn(target: Element): void {
    this.spell = { target };
  }

  /** The transcript has no box. A thread still `opening` has no place to keep yet: it returns at its bottom. */
  note({ prevRef, anchorRef }: PlaceRefs, opening: boolean): void {
    this.spell ??= { target: null };
    if (!opening) return;
    prevRef.current = NOT_LAID_OUT;
    anchorRef.current = null;
  }

  /** The transcript is back. True when `showOnReturn`'s message took the view, so there is no place to hold. */
  end(el: HTMLDivElement, { prevRef, anchorRef, content, writeTop }: PlaceRefs & {
    content: HTMLDivElement | null;
    writeTop: (top: number, behavior: ScrollBehavior) => void;
  }): boolean {
    const target = this.spell?.target ?? null;
    if (this.spell === null) return false;
    this.spell = null;
    if (target !== null && !target.isConnected) {
      // The turn finished and its message was drawn anew. It is near the end.
      prevRef.current = NOT_LAID_OUT;
      anchorRef.current = null;
      return false;
    }
    if (target !== null) {
      writeTop(el.scrollTop + target.getBoundingClientRect().top - el.getBoundingClientRect().top, "instant");
      anchorRef.current = anchorChild(el, content);
      return true;
    }
    // A browser may bring the element back scrolled to 0.
    if (Math.abs(el.scrollTop - prevRef.current.scrollTop) > 1) writeTop(prevRef.current.scrollTop, "instant");
    return false;
  }
}
