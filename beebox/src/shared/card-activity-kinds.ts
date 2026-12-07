/**
 * The activity kind vocabulary: the terse verbs a view, figure, the
 * companion pane, or a card's log button reports for the activity log. Lives in `shared/` so the
 * frontend can import the runtime array (`ACTIVITY_KINDS`) as a bundler-safe
 * value; `core/chat/card-activity.ts` re-exports the type.
 *
 * Order (least to most consequential): `scrolled`, `navigated`, `explored`,
 * `modified`, `pressed`. `pressed` is a deliberate report: the person pressed
 * something to tell the box (a card's `{% button action="log" %}`,
 * plan:card-action-buttons Track G); its own category travels in `activity`.
 */
export const ACTIVITY_KINDS = ["scrolled", "navigated", "explored", "modified", "pressed"] as const;

export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
