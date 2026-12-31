/**
 * A card the agent opened on the person's screen (`bbx chat open`,
 * `plan:agent-open-card`), shown in the reply where it happened: which card,
 * and the agent's reason. Not folded into the steps, because the person's
 * view changed and this says why. The card name opens it again.
 */

import { useCardIdentities } from "../../../hooks/useCardIdentities";
import { resolveContentTarget } from "../../../lib/view-url";
import { cardTitleOf } from "../trigger-notice";
import type { OnZoomView } from "../markdown-rendering";

export function CardOpenedRow({ target, why, onZoomView }: { target: string; why: string; onZoomView: OnZoomView | undefined }) {
  const view = resolveContentTarget(undefined, target);
  const path = view?.path ?? target;
  const title = useCardIdentities([path]).get(path)?.title ?? cardTitleOf(path);
  return (
    <div className="my-2 flex items-start gap-2 bbx-chat-plate rounded border border-warm-200 bg-warm-50 px-3 py-2 text-sm" data-card-opened={path}>
      <svg className="mt-0.5 h-4 w-4 shrink-0 text-card-soft" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18" strokeLinecap="round" />
      </svg>
      <p className="min-w-0 break-words">
        <span className="text-card-soft">Opened </span>
        {view !== null && onZoomView !== undefined ? (
          <button type="button" className="bbx-theme-link font-medium underline" onClick={() => onZoomView({ target: view, label: title })}>{title}</button>
        ) : <span className="font-medium text-card-ink">{title}</span>}
        <span className="text-card-soft"> · </span>
        <span className="text-card-ink">{why}</span>
      </p>
    </div>
  );
}
