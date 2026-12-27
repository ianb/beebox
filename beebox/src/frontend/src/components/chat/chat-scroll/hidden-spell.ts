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

/**
 * The row that stands for `target` now. The end of a turn replaces the row of a
 * sent message with the saved one, under another key: that row is found by its
 * entry id where it kept one, and otherwise it is the newest message sent, since
 * a later send names its own row.
 */
function currentRow(target: Element, content: HTMLDivElement | null): Element | null {
  if (target.isConnected) return target;
  const ids = (target.getAttribute("data-entry-uuids") ?? "").split(" ");
  const rows = Array.from(content?.querySelectorAll("[data-role]") ?? []);
  const same = rows.find((row) => (row.getAttribute("data-entry-uuids") ?? "").split(" ").some((id) => id !== "" && ids.includes(id)));
  if (same !== undefined) return same;
  const role = target.getAttribute("data-role");
  if (role !== "user" && role !== "captureBubble") return null;
  return rows.findLast((row) => row.getAttribute("data-role") === "user") ?? null;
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
    if (this.spell === null) return false;
    const wanted = this.spell.target;
    const target = wanted === null ? null : currentRow(wanted, content);
    this.spell = null;
    if (wanted !== null && target === null) {
      // The message is gone from the transcript. It was near the end.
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
