/**
 * What a click on a card link asks for. A plain click opens the card. Cmd-click
 * (Ctrl-click off the Mac) opens it in a tab behind, where the surface has tabs
 * for cards: inside a workspace card, which sets `CardTabsContext`. Elsewhere,
 * and for every other gesture, the browser follows the link's `href`.
 */

import { createContext, useContext } from "react";
import type { NavigateHint } from "./view-url";

export const CardTabsContext = createContext(false);

interface Click {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  button: number;
}

export function cardLinkClick(event: Click, hasTabs: boolean): "open" | "background" | "browser" {
  if (event.button !== 0 || event.shiftKey || event.altKey) return "browser";
  if (!event.metaKey && !event.ctrlKey) return "open";
  return hasTabs ? "background" : "browser";
}

/** The click reader for the surface a link is on. */
export function useCardLinkClick(): (event: Click) => ReturnType<typeof cardLinkClick> {
  const hasTabs = useContext(CardTabsContext);
  return (event) => cardLinkClick(event, hasTabs);
}

/** A link's hint, asking for a tab behind when the click did. */
export function hintFor(click: "open" | "background", label: string | undefined): NavigateHint | undefined {
  if (click === "background") return { ...(label === undefined ? {} : { label }), background: true };
  return label === undefined ? undefined : { label };
}
