/**
 * Answer command - Answer a pending question.
 *
 * This is the core logic shared by both CLI and web API. The state change,
 * the answered-card write, and the follow-up-job write all land in ONE guarded,
 * atomic commit (see `question-transition.ts`).
 *
 * A typed reply to a confirm question that is neither yes nor no is not an
 * answer: it dismisses the question and keeps the words as `dismissed-note`.
 */

import { withBoxWork } from "../../lib/box-maintenance/admission.js";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { renderFrontmatterBlock, splitCardContent } from "../../exports/cards.js";
import { z } from "zod";
import {
  parseCommandArgs,
  type CommandContext,
  type CommandDefinition,
  type CommandResult,
} from "../command-types.js";
import { getBoxTimeISO } from "../../lib/time.js";
import { assertNever } from "../../shared/invariant.js";
import { AnsweredVia, type AnsweredViaValue, type QuestionFields } from "../../schemas/question.js";
import { createQuestionFollowupJobTemplate } from "../../schemas/question-followup-job.js";
import { withQuestionTransition, resolveContainedQuestionPath, dismissPlan } from "../question-transition.js";
import { getBoxDir } from "../../lib/paths/core.js";


const AnswerArgsSchema = z.object({
  question: z.string().optional(),
  answer: z.string().optional(),
  selectedId: z.string().optional(),
  // Validated here (a Zod enum) rather than cast at the write site — a junk
  // `via` is rejected at the dispatch boundary, not silently recorded.
  via: AnsweredVia.optional(),
});
export type AnswerArgs = z.infer<typeof AnswerArgsSchema>;

/**
 * The normalized products of resolving a raw answer against a question:
 * - `answerText` → the card's `answer.text`;
 * - `selectedId` → the card's `answer.selected`;
 * - `jobAnswer`  → the follow-up job's `answer` (may fold a confirm decision
 *   and its note together so the follow-up agent sees both).
 */
interface ResolvedAnswer {
  answerText: string;
  selectedId: string | undefined;
  jobAnswer: string;
}

/** `dismissedNote` is set when the reply put the question away instead of answering it. */
interface AnswerResult extends CommandResult {
  data?: { path: string; answer?: string | undefined; selectedId?: string | undefined; dismissedNote?: string };
}

type ResolveResult = ({ ok: true } & ResolvedAnswer) | { ok: false; result: CommandResult };

/**
 * Resolve the raw answer/selectedId against a select-type question's options.
 */
function resolveSelectAnswer(
  rawAnswer: string,
  questionOptions: QuestionFields["input"]["options"] & object
): ResolveResult {
  // Label match takes precedence over the letter-index shortcut below: an
  // option literally labelled "a" (or "b", etc.) must resolve to itself even
  // when it isn't at the matching position, never to whatever option sits at
  // that letter's index.
  const match = questionOptions.find((o) => o.label.toLowerCase() === rawAnswer.toLowerCase());
  if (match) {
    return { ok: true, answerText: match.label, selectedId: match.id, jobAnswer: match.label };
  }

  const optionIndex = (rawAnswer.codePointAt(0) ?? 0) - 97;
  if (rawAnswer.length === 1 && optionIndex >= 0 && optionIndex < questionOptions.length) {
    const option = questionOptions[optionIndex];
    if (option) {
      return { ok: true, answerText: option.label, selectedId: option.id, jobAnswer: option.label };
    }
    return { ok: true, answerText: rawAnswer, selectedId: undefined, jobAnswer: rawAnswer };
  }

  const optionsList = questionOptions
    .map((o, i) => `  ${String.fromCodePoint(97 + i)}) ${o.label}`)
    .join("\n");
  return {
    ok: false,
    result: { success: false, error: `Invalid option. Available options:\n${optionsList}` },
  };
}

/**
 * Resolve a select question: by typed answer/letter, or by `selectedId` alone.
 */
function resolveSelect(
  args: { answer: string | undefined; selectedId: string | undefined },
  questionOptions: QuestionFields["input"]["options"] & object
): ResolveResult {
  // A typed answer (a label or a letter) takes precedence; the frontend form
  // sends the chosen option's label as `answer`, which resolves here.
  if (args.answer !== undefined) {
    return resolveSelectAnswer(args.answer, questionOptions);
  }
  // A select answered by `selectedId` alone — a direct API/CLI path (not the
  // web form, which sends the label as `answer`). Resolve the id to its label
  // so the recorded answer and the follow-up job carry the label, not an id.
  const option = questionOptions.find((o) => o.id === args.selectedId);
  if (!option) {
    return {
      ok: false,
      result: { success: false, error: `Unknown option id: ${args.selectedId ?? ""}` },
    };
  }
  return { ok: true, answerText: option.label, selectedId: option.id, jobAnswer: option.label };
}

/** "Juni: yes": in a shared chat the agent puts the person's name, at most three words, before a plain yes or no. */
const NAMED_YES_NO = /^[\p{L}'’.-]+(?: [\p{L}'’.-]+){0,2}: *(yes|no)[!.]*$/iu;

/** The yes or no a typed confirm answer means, or undefined when it is neither. */
function typedYesNo(answer: string): "yes" | "no" | undefined {
  const words = answer.trim();
  const normalized = (NAMED_YES_NO.exec(words)?.[1] ?? words).toLowerCase().replace(/[!.]+$/, "");
  if (["yes", "y", "true", "1"].includes(normalized)) return "yes";
  if (["no", "n", "false", "0"].includes(normalized)) return "no";
  return undefined;
}

/** The person's words when they typed a reply to a confirm question that is neither yes nor no. */
function neitherReply(fields: QuestionFields, args: { answer: string | undefined; selectedId: string | undefined }): string | undefined {
  if (fields.input.type !== "confirm" || args.selectedId !== undefined) return undefined;
  const words = (args.answer ?? "").trim();
  return words === "" || typedYesNo(words) !== undefined ? undefined : words;
}

/**
 * Resolve a confirm question. The new UI path sends `selectedId: "yes" | "no"`
 * directly with an optional free-text `answer` note; a typed free-text answer
 * still normalizes to yes/no. Words that are neither were taken by
 * {@link neitherReply}, so only an empty reply fails here.
 */
function resolveConfirm(
  args: { answer: string | undefined; selectedId: string | undefined }
): ResolveResult {
  if (args.selectedId !== undefined) {
    if (args.selectedId !== "yes" && args.selectedId !== "no") {
      return {
        ok: false,
        result: {
          success: false,
          error: `Confirm answer must be "yes" or "no" (got "${args.selectedId}")`,
        },
      };
    }
    const note = args.answer;
    return {
      ok: true,
      answerText: note ?? args.selectedId,
      selectedId: args.selectedId,
      jobAnswer: note ? `${args.selectedId} (${note})` : args.selectedId,
    };
  }

  const typed = typedYesNo(args.answer ?? "");
  if (typed !== undefined) {
    // Keep the name of the person who answered.
    const words = (args.answer ?? "").trim();
    const named = NAMED_YES_NO.test(words);
    return { ok: true, answerText: named ? words : typed, selectedId: typed, jobAnswer: named ? `${typed} (${words})` : typed };
  }
  return {
    ok: false,
    result: { success: false, error: "Confirm questions require a yes/no answer" },
  };
}

/**
 * Resolve the final answer text, selected id, and follow-up-job answer for a
 * question, applying select/confirm normalization.
 */
function resolveAnswer(
  fields: QuestionFields,
  args: { answer: string | undefined; selectedId: string | undefined }
): ResolveResult {
  const inputType = fields.input.type;
  switch (inputType) {
    case "select":
      return resolveSelect(args, fields.input.options ?? []);
    case "confirm":
      return resolveConfirm(args);
    case "text":
      return {
        ok: true,
        answerText: args.answer ?? "",
        selectedId: args.selectedId,
        jobAnswer: args.answer ?? "",
      };
    default:
      return assertNever(inputType);
  }
}

/**
 * Build a collision-proof follow-up job filename: the box time, the question's
 * slug, and a short random suffix — so two questions answered in the same
 * second (the old second-resolution name collided) still get distinct files.
 */
function buildJobFilename(boxRoot: string, questionRef: string): string {
  const timestamp = getBoxTimeISO(boxRoot).replace(/[.:]/g, "-").slice(0, 19);
  const slug =
    path
      .basename(questionRef, ".card")
      .replace(/[^\w-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "question";
  const suffix = randomUUID().slice(0, 8);
  return `${timestamp}-${slug}-${suffix}.question-followup.job.card`;
}

/** The follow-up job a web or CLI answer writes beside the answered card. */
function followupJob({ boxRoot, questionRef, fields, answer }: { boxRoot: string; questionRef: string; fields: QuestionFields; answer: string }): { absPath: string; content: string } {
  const absPath = path.join(getBoxDir(boxRoot, "jobs"), buildJobFilename(boxRoot, questionRef));
  const content = createQuestionFollowupJobTemplate({
    description: `Follow up on answered question: ${fields.prompt}`,
    questionRef,
    directive: fields.directive ?? "Process the answer to this question",
    answer,
    ...(fields.learning !== undefined && { learning: fields.learning }),
  });
  return { absPath, content };
}

async function executeAnswer(
  ctx: CommandContext,
  args: Record<string, unknown>
): Promise<AnswerResult> {
  const answerArgs = parseCommandArgs(args, AnswerArgsSchema);

  if (!answerArgs.question) {
    return { success: false, error: "Question path is required" };
  }
  if (!answerArgs.answer && !answerArgs.selectedId) {
    return { success: false, error: "Answer or selectedId is required" };
  }

  const via: AnsweredViaValue = answerArgs.via ?? "cli";
  const question = answerArgs.question;

  const contained = resolveContainedQuestionPath(ctx.boxRoot, question);
  if (!contained.ok) {
    return { success: false, error: contained.error };
  }
  const { fullPath, relativePath } = contained;
  let resolved: ResolvedAnswer | undefined;
  let jobRelative: string | undefined;
  let dismissedNote: string | undefined;

  const outcome = await withQuestionTransition({
    ctx,
    fullPath,
    questionRef: question,
    // Answering is allowed from every non-terminal state: expired and
    // dismissed questions stay answerable; only `answered` is terminal.
    allowedStates: ["pending", "expired", "dismissed"],
    disallowedMessage: () => "Question is already answered; an answered question is terminal",
    plan: async ({ fields, content }) => {
      const reply = { answer: answerArgs.answer, selectedId: answerArgs.selectedId };
      const note = neitherReply(fields, reply);
      if (note !== undefined) {
        dismissedNote = note;
        return { ok: true, plan: dismissPlan({ boxRoot: ctx.boxRoot, fullPath, fields, content, note }) };
      }
      const r = resolveAnswer(fields, reply);
      if (!r.ok) return { ok: false, result: r.result };
      resolved = r;

      fields.answer = {
        text: r.answerText,
        ...(r.selectedId !== undefined && { selected: r.selectedId }),
      };
      fields["answered-at"] = getBoxTimeISO(ctx.boxRoot);
      fields["answered-via"] = via;
      // Clear the timestamp of a prior expired/dismissed state: a card carries
      // at most one of `answered-at`, `dismissed-at`, `expired-at` (the
      // schema's coherence refinement enforces this).
      delete fields["dismissed-at"];
      delete fields["expired-at"];

      const split = splitCardContent(content);
      const cardContent = renderFrontmatterBlock(fields, split.body);

      // A chat answer writes no job: the agent did the directive in the
      // conversation before answering (a fresh box has no wakeup to run one).
      const job = via === "chat" ? null : followupJob({ boxRoot: ctx.boxRoot, questionRef: relativePath, fields, answer: r.jobAnswer });
      if (job !== null) jobRelative = path.relative(ctx.boxRoot, job.absPath);

      return {
        ok: true,
        plan: {
          // Job FIRST, then the card: the card's `answered-at` is the commit
          // point, so the follow-up job must already exist on disk before it
          // (see applyAndCommit's write-order invariant). A crash between the
          // two writes leaves job+pending-question (recoverable), never an
          // answered card with no job.
          writes: [
            ...(job === null ? [] : [{ absPath: job.absPath, content: job.content }]),
            { absPath: fullPath, content: cardContent },
          ],
          commit: {
            message: `Answer question: ${path.basename(question, ".card")}`,
            trailers: { "Answered-Via": via },
          },
        },
      };
    },
  });
  if (!outcome.ok) {
    return { success: false, error: outcome.result.error ?? "Failed to answer" };
  }

  if (dismissedNote !== undefined) {
    ctx.writeLine(`Dismissed, not answered: ${relativePath}`);
    ctx.writeLine("  The reply is neither yes nor no, so no answer was recorded and no follow-up job was created.");
    ctx.writeLine(`  Saved as a note: ${dismissedNote}`);
    ctx.writeLine("  If the person did mean yes or no, answer again with just that word.");
    return { success: true, data: { path: relativePath, dismissedNote } };
  }

  ctx.writeLine(`Answered: ${relativePath}`);
  if (resolved) {
    ctx.writeLine(`  Answer: ${resolved.answerText}`);
    if (resolved.selectedId) {
      ctx.writeLine(`  Selected: ${resolved.selectedId}`);
    }
  }
  if (jobRelative) {
    ctx.writeLine(`  Created follow-up job: ${jobRelative}`);
  }

  return {
    success: true,
    data: {
      path: relativePath,
      answer: resolved?.answerText,
      selectedId: resolved?.selectedId,
    },
  };
}

/** HTTP and CLI answers share one admitted span; a migration's question is answered like any other once its owner is gone. */
export function answerWithAdmission(opts: { ctx: CommandContext; args: Record<string, unknown>; onRecorded?: (result: AnswerResult) => void }): Promise<AnswerResult> {
  const { ctx, args } = opts;
  return withBoxWork({ boxRoot: ctx.boxRoot, reason: "answer" }, async () => {
    const result = await executeAnswer(ctx, args);
    if (result.success) opts.onRecorded?.(result);
    return result;
  });
}

export const answerCommand: CommandDefinition = {
  name: "answer",
  description: "Answer a pending question",
  args: [
    {
      name: "question",
      description: "Question card path (relative to box root)",
      required: true,
      type: "string",
    },
    {
      name: "answer",
      description: "Answer text or option ID (a, b, c, etc.); on a yes/no question, other words dismiss it and are kept as a note",
      required: true,
      type: "string",
    },
    {
      name: "selectedId",
      description: "Selected option ID (for select questions)",
      required: false,
      type: "string",
    },
    {
      name: "via",
      description: "Answer source (web, cli, or chat; a chat answer writes no follow-up job)",
      required: false,
      default: "cli",
      type: "string",
    },
  ],
  execute: executeAnswer,
};

export { executeAnswer };
