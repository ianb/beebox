/**
 * The questions surface: pending questions as answerable forms, everything
 * else as a muted archive below. Self-sufficient (fetches its own data,
 * live-refreshes on question/card events), so it serves both the
 * canonical Questions card and authored `view: questions` cards. The
 * query-card form (group-by, generic list renderer) is
 * future design (plan:interface-as-cards).
 *
 * The archive is not a dead end: `answered` shows the recorded answer;
 * `dismissed`/`expired` are demoted, not closed — they keep the answer form
 * (Track C — expiry/dismissal only lower visibility, they never synthesize
 * an answer or foreclose one).
 */

import { Link, useParams } from "@tanstack/react-router";
import { href } from "../../lib/routing";
import { trpc } from "../../lib/trpc/client";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { oneOf } from "../../lib/live-refresh";
import { QuestionForm, type QuestionInfo } from "./QuestionForm/view";
import { useAnswerInChat } from "./question-tab";
import { renderQuestionAnswer } from "./answer-display";
import { bbxSource } from "../../lib/source-tag";
import { CARD_BODY_INSET } from "../../lib/card-body-inset";
import { Stack } from "../ui/Stack";
import { Card } from "../ui/Card";
import { Text } from "../ui/Text";
import { StatusMessage } from "../ui/StatusMessage";
import { StatusBadge } from "../ui/StatusBadge";

function answeredCard(q: QuestionInfo) {
  return (
    <Card key={q.path} padding="sm" border="subtle" muted {...bbxSource("card", q.relativePath)}>
      <Stack gap="xs">
        <Text as="div" size="sm" weight="medium" tone="emphasis">
          {q.prompt ?? q.name}
        </Text>
        {renderQuestionAnswer(q, { size: "sm", tone: "default" })}
        <StatusBadge status={q.state ?? "answered"} size="sm" className="self-start" />
      </Stack>
    </Card>
  );
}

function demotedCard(q: QuestionInfo, actions: { onAnswered: () => void; answerInChat: ((path: string) => void) | undefined }) {
  const { onAnswered, answerInChat } = actions;
  return (
    <Stack key={q.path} gap="xs">
      {q.provisional === undefined ? <StatusBadge status={q.state ?? "expired"} size="sm" className="self-start" /> : (
        // The box's decision, never the person's answer
        // (plan:questions-later-and-figure-it-out, Track C).
        <div data-testid="question-box-decided">
          <Text as="p" size="sm" weight="semibold">The box decided for now: {q.provisional.decision}</Text>
          <Text as="p" size="sm" tone="subtle">{q.provisional.reasoning}</Text>
        </div>
      )}
      <QuestionForm question={q} sourcePath={q.relativePath} onAnswered={onAnswered}
        {...(answerInChat === undefined ? {} : { onAnswerInChat: () => answerInChat(q.relativePath) })} />
    </Stack>
  );
}

/**
 * A question card that failed to parse against `QuestionSchema` — bad
 * frontmatter, a lifecycle-coherence violation, etc. It carries none of the
 * typed question fields, only its raw `CardInfo`, so this renders just
 * enough to get the boxholder to the raw file: a link to `/browse/<path>`
 * where the card's frontmatter table and body are visible for hand-editing.
 */
function invalidCard(q: QuestionInfo, boxSlug: string | undefined) {
  const label = q.relativePath;
  return (
    <Card key={q.path} padding="sm" border="default" {...bbxSource("card", q.relativePath)}>
      <Stack gap="xs">
        <Text as="div" size="sm" weight="medium" tone="danger">
          Invalid question card
        </Text>
        {boxSlug !== undefined ? (
          <Link to={href(`/${boxSlug}/browse/${q.relativePath}`)} className="self-start">
            <Text as="span" size="sm" tone="emphasis">{label}</Text>
          </Link>
        ) : (
          <Text as="span" size="sm" tone="emphasis">{label}</Text>
        )}
      </Stack>
    </Card>
  );
}

export function QuestionsList() {
  return (
    <div className={CARD_BODY_INSET}>
      <QuestionsBody />
    </div>
  );
}

function QuestionsBody() {
  const utils = trpc.useUtils();
  const { data, isLoading } = trpc.status.questions.useQuery();
  const { boxSlug } = useParams({ strict: false });
  const answerInChat = useAnswerInChat();

  const questions = data?.items ?? [];

  useLiveRefresh({
    when: oneOf("question-answered", "question-dismissed", "question-expired", "card-created", "file-change"),
    refresh: () => { void utils.status.questions.invalidate(); },
  });

  const onAnswered = () => void utils.status.questions.invalidate();

  // Malformed cards (bad frontmatter, etc.) come back from status.questions
  // with `invalid: true` and no `state` — they must stay visible so the
  // boxholder can find and fix them, but they don't belong in any state
  // bucket (they aren't pending, answered, dismissed, or expired).
  const invalid = questions.filter((q) => q.invalid === true);
  const pending = questions.filter((q) => q.invalid !== true && q.state === "pending");
  const answered = questions.filter((q) => q.invalid !== true && q.state === "answered");
  const putAway = questions.filter(
    (q) => q.invalid !== true && (q.state === "dismissed" || q.state === "expired")
  );
  const decided = putAway.filter((q) => q.provisional !== undefined);
  const demoted = putAway.filter((q) => q.provisional === undefined);
  const archive = [...demoted, ...answered];

  if (isLoading) {
    return <StatusMessage busy>Loading...</StatusMessage>;
  }

  return (
    <Stack gap="lg">
      {pending.length === 0 && archive.length === 0 && decided.length === 0 && invalid.length === 0 ? (
        <Text as="p" tone="subtle">No questions yet.</Text>
      ) : null}

      {invalid.length > 0 ? (
        <Stack gap="sm">
          <Text as="h2" size="sm" weight="semibold" tone="danger" uppercase>
            Invalid
          </Text>
          <Stack gap="sm">
            {invalid.map((q) => invalidCard(q, boxSlug))}
          </Stack>
        </Stack>
      ) : null}

      {pending.length > 0 ? (
        <Stack gap="lg">
          {pending.map((q) => (
            <QuestionForm
              key={q.path}
              question={q}
              sourcePath={q.relativePath}
              onAnswered={onAnswered}
              {...(answerInChat === undefined ? {} : { onAnswerInChat: () => answerInChat(q.relativePath) })}
            />
          ))}
        </Stack>
      ) : null}

      {decided.length > 0 ? (
        <Stack gap="sm">
          <Text as="h2" size="sm" weight="semibold" tone="subtle" uppercase>
            The box decided for now
          </Text>
          <Stack gap="sm">
            {decided.map((q) => demotedCard(q, { onAnswered, answerInChat }))}
          </Stack>
        </Stack>
      ) : null}

      {archive.length > 0 ? (
        <Stack gap="sm">
          <Text as="h2" size="sm" weight="semibold" tone="subtle" uppercase>
            Archive
          </Text>
          <Stack gap="sm">
            {demoted.map((q) => demotedCard(q, { onAnswered, answerInChat }))}
            {answered.map((q) => answeredCard(q))}
          </Stack>
        </Stack>
      ) : null}
    </Stack>
  );
}
