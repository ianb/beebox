/**
 * Which box view draws a card type on a page, and which others the card offers.
 * The page and `bbx view states` share this rule. The conversation strip has
 * its own (`strip-types.ts`).
 */

/** The part of a view's metadata the rule reads. */
export interface PageViewCandidate {
  slug: string;
  rendersCardTypes: readonly string[];
  /** The view's `trial` export: a link or the view chooser opens it, and it is never the default. */
  trial: boolean;
}

export interface PageViews<T> {
  /** The default: the first by slug that is not a trial. Null leaves the type to the built-in display. */
  preferred: T | null;
  /** Every other view of the type, by slug. */
  others: T[];
}

export function pageViewsFor<T extends PageViewCandidate>(views: readonly T[], type: string): PageViews<T> {
  const drawing = views.filter((view) => view.rendersCardTypes.includes(type)).toSorted((a, b) => a.slug.localeCompare(b.slug));
  const preferred = drawing.find((view) => !view.trial) ?? null;
  return { preferred, others: drawing.filter((view) => view !== preferred) };
}
