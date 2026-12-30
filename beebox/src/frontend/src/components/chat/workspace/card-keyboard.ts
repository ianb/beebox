/**
 * Who has the keyboard when a card is full screen. The message box takes focus
 * by itself when a page opens (`composerAutofocus`), and then a card that works
 * as an app never sees its own keys. So a page that opens on a full-screen card
 * gives the card the focus, unless the person has begun to use something else.
 */

import { workspacePanelId } from "./address";

/** How long to wait for the card to be drawn: about two seconds of frames. */
const MAX_FRAMES = 120;

/** Whether a card fills the window now. */
export function cardFillsWindow(): boolean {
  return document.querySelector("[data-card-focused]:not([hidden])") !== null;
}

/** Nothing has the focus, or an empty message box that nobody dictates into. */
function focusIsFree(): boolean {
  const { activeElement } = document;
  if (activeElement === null || activeElement === document.body) return true;
  return activeElement instanceof HTMLTextAreaElement && activeElement.id.startsWith("bbx-composer-input")
    && activeElement.value.trim() === "" && !activeElement.readOnly;
}

export function giveCardKeyboard(path: string): void {
  focusWhenDrawn(path, MAX_FRAMES);
}

function focusWhenDrawn(path: string, frames: number): void {
  if (!focusIsFree()) return;
  const panel = document.getElementById(workspacePanelId(path));
  if (panel !== null && panel.closest("[hidden]") === null) panel.focus({ preventScroll: true });
  else if (frames > 0) requestAnimationFrame(() => focusWhenDrawn(path, frames - 1));
}
