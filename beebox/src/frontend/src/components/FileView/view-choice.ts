/**
 * The views a card offers and the one a link or the view chooser asked for. The
 * choice is `ViewTarget.viewer` (`?view=`): a box view's file name, or a
 * built-in's name.
 */

import type { FileRenderer } from "../../file-type-registry";
import type { CardViewBinding } from "../../lib/view-bindings";
import type { PageViews } from "@shared/page-views";
import { AuthoredRendererMarker } from "./ActiveFileRenderer";

/** A view a link named that the card does not have, and the names it does have. */
export interface MissingView {
  name: string;
  known: string[];
}

function boxViewRenderer(view: CardViewBinding): FileRenderer {
  return { name: view.slug, view, Component: AuthoredRendererMarker, priority: 100 };
}

/** The preferred box view, the box's other views, then the built-ins. With no preferred view a built-in leads. */
export function cardRenderers(views: PageViews<CardViewBinding> | null, builtins: FileRenderer[]): FileRenderer[] {
  if (views === null) return builtins;
  const others = views.others.map(boxViewRenderer);
  return views.preferred === null ? [...builtins, ...others] : [boxViewRenderer(views.preferred), ...others, ...builtins];
}

/**
 * The renderer to show. A name matches a view's file, then a built-in, then a
 * view's title (how links named a view before 2026-12-29). A name that matches
 * nothing shows the first renderer, and `missing` says so for the notice. Until
 * the box's views are listed (`listed`), the name may still be one of them.
 */
export function chooseRenderer(renderers: readonly FileRenderer[], { requested, listed }: { requested: string | null; listed: boolean }): { active: FileRenderer | undefined; missing: MissingView | null } {
  const first = renderers.at(0);
  if (requested === null || requested === "") return { active: first, missing: null };
  const found = renderers.find((r) => r.view?.slug === requested) ?? renderers.find((r) => r.view === undefined && r.name === requested)
    ?? renderers.find((r) => r.view?.name === requested);
  if (found !== undefined) return { active: found, missing: null };
  return { active: first, missing: listed ? { name: requested, known: renderers.map((r) => r.name) } : null };
}
