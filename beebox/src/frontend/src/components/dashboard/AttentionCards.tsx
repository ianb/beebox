/**
 * Attention cards — pending questions and inbox items, side by side. Hidden
 * entirely if both are zero.
 */

import { Link, useParams } from "@tanstack/react-router";
import { href } from "../../lib/routing";
import type { QuestionInfo } from "../questions/QuestionForm/view";
import { bbxSource } from "../../lib/source-tag";
import { Card } from "../ui/Card";
import { StatusBadge } from "../ui/StatusBadge";
import { cardUrl } from "@shared/card-url";
import { List } from "../ui/List";

interface AttentionCardsProps {
  questions: QuestionInfo[];
  inboxCount: number;
}

export function AttentionCards({ questions, inboxCount }: AttentionCardsProps) {
  const { boxSlug } = useParams({ strict: false });
  const pendingQuestions = questions.filter((q) => q.state === "pending");

  if (pendingQuestions.length === 0 && inboxCount === 0) {
    return null;
  }

  return (
    <section aria-label="Needs attention" className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Questions */}
      {pendingQuestions.length > 0 && (
        <Card shadow border="none">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-warm-700">
              Questions
              <StatusBadge status="pending" className="ml-2">{pendingQuestions.length}</StatusBadge>
            </h2>
          </div>
          <List gap="xs">
            {pendingQuestions.slice(0, 5).map((q) => (
              <li key={q.path} className="text-sm" {...bbxSource("card", q.relativePath)}>
                <Link
                  to={href(cardUrl(boxSlug ?? "", q.relativePath))}
                  className="text-primary hover:text-primary-dark hover:underline"
                >
                  {q.prompt || q.name}
                </Link>
              </li>
            ))}
            {pendingQuestions.length > 5 && (
              <li className="text-xs text-warm-700">
                +{pendingQuestions.length - 5} more
              </li>
            )}
          </List>
        </Card>
      )}

      {/* Inbox */}
      {inboxCount > 0 && (
        <Card shadow border="none">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-warm-700">
              Inbox
              <StatusBadge status="new" className="ml-2">{inboxCount}</StatusBadge>
            </h2>
            <Link
              id="bbx-dashboard-inbox-browse"
              to={href(`/${boxSlug}/browse/_content/inbox`)}
              className="text-xs text-primary hover:text-primary-dark"
            >
              Browse &rarr;
            </Link>
          </div>
          <p className="text-sm text-warm-700">
            {inboxCount} item{inboxCount !== 1 ? "s" : ""} waiting
          </p>
        </Card>
      )}
    </section>
  );
}
