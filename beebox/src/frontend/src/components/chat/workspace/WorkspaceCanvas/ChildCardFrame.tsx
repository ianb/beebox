/**
 * What a child card adds around its content: the tint over the card below, and
 * a bar that names that card and closes the child. Flat colors only: a
 * household screen on a Raspberry Pi shows these pages.
 */

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Button } from "../../../ui/Button";
import { CloseButton } from "../../../ui/CloseButton";
import { ControlIcon } from "../PaneControls";
import { escapeLayerOpen } from "../../../../lib/escape-layers";
import { isComposing } from "../../../../lib/ime";
import type { PaneId } from "../state-types.js";

function ChildCardShade({ belowName, onClose }: ChildCard) {
  // The bar's button is the keyboard's way back; this one is for a pointer.
  return <button type="button" className="bbx-child-shade" tabIndex={-1} aria-hidden="true" title={`Back to ${belowName}`} onClick={onClose} />;
}

function ChildCardBar({ pane, belowName, onClose, onPromote }: ChildCard) {
  return <div className="bbx-child-bar">
    <Button id={`bbx-pane-${pane}-child-back`} intent="ghost" size="sm" onClick={onClose} className="min-w-0"
      icon={<ControlIcon path="M15 5l-7 7 7 7" />}><span className="truncate">Back to {belowName}</span></Button>
    <span className="flex-1" />
    <Button id={`bbx-pane-${pane}-child-tab`} intent="ghost" size="sm" onClick={onPromote} className="shrink-0">Open in its own tab</Button>
    <CloseButton id={`bbx-pane-${pane}-child-close`} size="sm" label={`Close, back to ${belowName}`} onClick={onClose} />
  </div>;
}

/** What a child shows and does beyond its content; null for a tab of its own. */
export interface ChildCard { pane: PaneId; belowName: string; onClose: () => void; onPromote: () => void }

/** The same elements around every card, so a child that takes its own tab stays mounted. */
export function CardFrame({ child, visible, children }: { child: ChildCard | null; visible: boolean; children: ReactNode }) {
  const front = visible ? child : null;
  return <div className="bbx-workspace-sheet">
    {front === null ? null : <ChildCardShade {...front} />}
    <div className={child === null ? "contents" : "bbx-child-sheet"}>
      {front === null ? null : <ChildCardBar {...front} />}
      {children}
    </div>
  </div>;
}

function inTextField(target: Element): boolean {
  return target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

/** Escape inside the child closes it, unless a menu, a dialog, a text field or the card itself takes the key. */
export function useChildEscape({ desk, active, child }: { desk: RefObject<HTMLElement | null>; active: boolean; child: ChildCard | null }): void {
  const latest = useRef(child);
  const listening = active && child !== null;
  useEffect(() => { latest.current = child; });
  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.repeat || event.defaultPrevented || isComposing(event) || escapeLayerOpen()) return;
      if (!(event.target instanceof Element) || desk.current?.contains(event.target) !== true || inTextField(event.target)) return;
      // Dictation and point selection take the key too, in listeners that may run after this one.
      setTimeout(() => { if (!event.defaultPrevented) latest.current?.onClose(); }, 0);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [listening, desk]);
}

/** When the child on a card closes, focus returns to the link that opened it, or to the card. */
export function useFocusReturn({ desk, covered, visible }: { desk: RefObject<HTMLElement | null>; covered: boolean; visible: boolean }): () => void {
  const opener = useRef<Element | null>(null);
  const wasCovered = useRef(false);
  useEffect(() => {
    const uncovered = wasCovered.current && !covered && visible;
    wasCovered.current = covered;
    if (!uncovered) return;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && focused.closest("[inert]") === null) return;
    const back = opener.current instanceof HTMLElement && desk.current?.contains(opener.current) === true
      ? opener.current : desk.current?.querySelector<HTMLElement>('[role="tabpanel"]');
    back?.focus({ preventScroll: true });
  }, [covered, visible, desk]);
  return () => { opener.current = document.activeElement; };
}
