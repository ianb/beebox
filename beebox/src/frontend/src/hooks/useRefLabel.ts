/**
 * What a citation chip calls the card its ref names: the card's own title (an
 * email's subject), else a name read from the file name. A file name cannot
 * give the title back: slugging drops apostrophes and cuts long subjects
 * (issues/closed/bugs/2026-09-02-apostrophes-lost-in-slugs-and-titles.md).
 */

import { refLabel } from "../lib/ref-label";
import type { ViewTarget } from "../lib/view-url";
import { useCardIdentities } from "./useCardIdentities";

/** `target` is the resolved ref, null when it escapes the box. Until the title arrives, or without one, the file name stands in. */
export function useRefLabel(ref: string, target: ViewTarget | null): string {
  const card = target !== null && target.path.endsWith(".card") ? target.path : null;
  const identities = useCardIdentities(card === null ? [] : [card]);
  return (card === null ? undefined : identities.get(card)?.title) ?? refLabel(ref);
}
