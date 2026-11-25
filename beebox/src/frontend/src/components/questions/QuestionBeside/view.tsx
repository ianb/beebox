/**
 * A question beside the chat (plan:questions-later-and-figure-it-out,
 * Track A): the question pasted onto a stub card. No answer controls: the
 * person answers in the chat, in their own words, so a select question lists
 * its choices in a line. The pinned row offers the two other choices: "Later"
 * puts it away, "Decide for me" hands it to the box (the figure-it-out skill). A question the box
 * decided says so, and is still the person's to answer.
 *
 * The look lives in `themes/question-beside.css`, keyed on
 * `data-question-beside`; `data-chat-side` says where the notch points.
 */

import { useId, type ReactNode } from "react";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { MaterialContext } from "../../ui/material";
import { bbxSource } from "../../../lib/source-tag";
import { LATER } from "../question-close";
import { optionsLine } from "./options-line";
import { QuestionContext, type QuestionInfo } from "../QuestionForm/view";

export interface BesideActions {
  onLater: () => void;
  onFigureOut: () => void;
  /** The background start is in flight. */
  figuring: boolean;
  /** Set when the chat is hidden on the desktop, so "Answer in the chat" can bring it back. */
  onShowChat: (() => void) | undefined;
  /** Where the chat is, for the notch: beside on the desktop, below the card on the phone. */
  chatSide: "left" | "right" | "below";
}

/** The box's provisional decision, in words that never make it the person's. */
function BoxDecided({ decision, reasoning }: { decision: string; reasoning: string }) {
  return (
    <div className="mb-3" data-testid="question-box-decided">
      <Text as="p" size="sm" weight="semibold">The box decided for now: {decision}</Text>
      <Text as="p" size="sm" tone="subtle">{reasoning}</Text>
    </div>
  );
}

/**
 * The patch the question sits on. It lies on the card's paper, so the text,
 * hints and ghost buttons on it take the card's ink (`MaterialContext`).
 */
export function QuestionPatch({ path, chatSide, labelledBy, children }: {
  path: string;
  chatSide: BesideActions["chatSide"];
  /** The prompt heading's id, so the patch is a group named by its question. */
  labelledBy?: string;
  children: ReactNode;
}) {
  const groupProps = labelledBy === undefined ? {} : { role: "group", "aria-labelledby": labelledBy };
  return (
    <div className="bbx-question-patch" data-question-beside="" data-chat-side={chatSide} {...groupProps} {...bbxSource("card", path)}>
      <MaterialContext.Provider value>{children}</MaterialContext.Provider>
    </div>
  );
}

export function QuestionBeside({ question, actions }: { question: QuestionInfo; actions: BesideActions }) {
  const { onLater: handleLater, onFigureOut: handleFigureOut, onShowChat: handleShowChat } = actions;
  const choices = question.inputType === "select" ? optionsLine(question.options) : null;
  const decided = question.provisional;
  const pending = question.state === "pending";
  // The prompt names the patch, so each question's "Later" is that question's.
  const headingId = useId();
  return (
    <QuestionPatch path={question.relativePath} chatSide={actions.chatSide} labelledBy={headingId}>
      <QuestionContext question={question} headingId={headingId} />
      {choices === null ? null : <Text as="p" className="bbx-question-choices mb-3">{choices}</Text>}
      {decided === undefined ? null : <BoxDecided decision={decided.decision} reasoning={decided.reasoning} />}
      <div className="bbx-question-row">
        {handleShowChat === undefined
          ? <Text as="p" size="sm" tone="subtle">{decided === undefined ? "Answer in the chat." : "Answer it yourself in the chat."}</Text>
          : <Button type="button" intent="secondary" size="sm" onClick={handleShowChat}>Answer in the chat</Button>}
        {pending ? <Button type="button" intent="ghost" size="sm" onClick={handleLater}>{LATER}</Button> : null}
        {pending && decided === undefined ? (
          <Button type="button" intent="ghost" size="sm" loading={actions.figuring} loadingLabel="Handing it off…" onClick={handleFigureOut}
            title="The box decides for now, or asks it again more simply">
            Decide for me
          </Button>
        ) : null}
      </div>
    </QuestionPatch>
  );
}
