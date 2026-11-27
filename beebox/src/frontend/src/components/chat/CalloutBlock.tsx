/**
 * Renders a single `<callout>` block — durable, self-contained content
 * the user must see. `context` renders as a quiet label above the body.
 * The body renders as markdown so the agent can use formatting.
 *
 * See `lib/structured-output-parsing.ts` for the data model and
 * `plan:narration-mode` for the design rationale.
 */

import { useCallback } from "react";
import { Markdown } from "../Markdown/body";
import type { CalloutData } from "../../lib/structured-output-parsing";
import type { OnZoomView } from "./ChatMessages/view";
import type { ViewTarget } from "../../lib/view-url";
import { cn } from "../../lib/cn";
import { splitPersonaParts, stripPersonaShells } from "@shared/persona-tags";
import { PersonaSpan } from "./PersonaSpan";

export function CalloutBlock({
  callout,
  onZoomView,
  className,
}: {
  callout: CalloutData;
  onZoomView?: OnZoomView;
  className?: string;
}) {
  const handleNavigate = useCallback(
    (target: ViewTarget) => {
      if (onZoomView) onZoomView({ target, label: target.path });
    },
    [onZoomView],
  );
  return (
    <div
      className={cn(
        "bbx-chat-callout my-3 border-l-4 border-accent rounded-r",
        "bg-accent-50 px-4 py-3",
        className,
      )}
    >
      <div className="bbx-chat-callout-context text-xs font-medium text-accent-700 mb-1">
        {callout.context}
      </div>
      <div className="prose prose-sm max-w-none">
        {splitPersonaParts(callout.body).map((part, i) =>
          part.type === "plain" ? (
            <Markdown key={i} onNavigate={handleNavigate}>{stripPersonaShells(part.text)}</Markdown>
          ) : (
            <PersonaSpan key={i} name={part.name}>
              <Markdown onNavigate={handleNavigate}>{stripPersonaShells(part.text)}</Markdown>
            </PersonaSpan>
          )
        )}
      </div>
    </div>
  );
}

/**
 * Render a group of callouts stacked vertically.
 */
export function CalloutStack({
  callouts,
  onZoomView,
  className,
}: {
  callouts: CalloutData[];
  onZoomView?: OnZoomView;
  className?: string;
}) {
  if (callouts.length === 0) return null;
  return (
    <div className={className}>
      {callouts.map((c, i) => <CalloutBlock key={i} callout={c} onZoomView={onZoomView} />)}
    </div>
  );
}
