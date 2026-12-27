/**
 * The two ways into selection mode ("Select content"): the app bar's button
 * and, on a phone, a row in the profile menu.
 *
 * On a phone the bar has no room for the button beside the place name, so the
 * button is in the bar only while the mode is on, as the way out of it. The
 * breakpoint is Tailwind's `sm`, in both the class and `WIDE_QUERY`.
 */

import { useEffect, useRef, useSyncExternalStore } from "react";
import { MenuItem } from "../ui/menu-item";
import { usePointSelection } from "../point-selection-context";
import { captureSelectedText } from "../SelectionCapture";
import { COMPOSER_FOCUS_KEYS } from "../chat/shortcuts";

const WIDE_QUERY = "(min-width: 640px)";

function subscribeWide(onChange: () => void): () => void {
  const media = window.matchMedia(WIDE_QUERY);
  media.addEventListener("change", onChange);
  return () => { media.removeEventListener("change", onChange); };
}

const wideSnapshot = () => window.matchMedia(WIDE_QUERY).matches;

export function PointSelectionButton({ standalone }: { standalone: boolean }) {
  const mode = usePointSelection();
  const capturedOnPress = useRef(false);
  useEffect(() => { if (standalone) mode?.setActive(false); }, [standalone, mode]);
  if (standalone || !mode) return null;
  return <button id="bbx-point-select" type="button" aria-label={mode.active ? "Done selecting" : "Select content"}
    title={mode.active ? "Done selecting" : "Select content (Ctrl+L adds selected text)"} aria-pressed={mode.active}
    aria-keyshortcuts={mode.active ? undefined : COMPOSER_FOCUS_KEYS}
    onPointerDown={(event) => {
      if (event.pointerType === "mouse" && !mode.active && captureSelectedText()) {
        event.preventDefault();
        capturedOnPress.current = true;
      }
    }}
    onClick={(event) => {
      if (capturedOnPress.current) { capturedOnPress.current = false; return; }
      if (event.detail === 0 && !mode.active && captureSelectedText()) return;
      mode.setActive(!mode.active);
    }}
    className={`h-8 w-8 shrink-0 items-center justify-center rounded-md text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${mode.active ? "inline-flex bg-white/30" : "hidden sm:inline-flex hover:bg-white/20"}`}>
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 3 12 9-5.7.8-2.6 5.1L5 3Z" />
      <circle cx="18" cy="18" r="3.5" />
      <path d="M18 16.8v2.4m-1.2-1.2h2.4" />
    </svg>
  </button>;
}

/** The profile menu's row, on a phone only. Not rendered (rather than hidden) when wide: the menu's arrow keys stop at a hidden row. */
export function PointSelectionMenuItem({ standalone }: { standalone: boolean }) {
  const mode = usePointSelection();
  const wide = useSyncExternalStore(subscribeWide, wideSnapshot);
  if (standalone || !mode || mode.active || wide) return null;
  return <MenuItem id="bbx-profile-menu-point-select" onClick={() => { mode.setActive(true); }}>Select content</MenuItem>;
}
