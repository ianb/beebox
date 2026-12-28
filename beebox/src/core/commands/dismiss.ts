/**
 * Dismiss command - Dismiss a pending question.
 *
 * Sets `dismissed-at` on a pending question (the boxholder declined to answer it)
 * under the same guarded, atomic transition as `answer` — but with NO follow-up
 * job. Dismissed questions stay answerable later (an un-dismissal is the
 * boxholder's prerogative; see the answer command's allowed states).
 */

import { z } from "zod";
import {
  parseCommandArgs,
  type CommandContext,
  type CommandDefinition,
  type CommandResult,
} from "../command-types.js";
import { withQuestionTransition, resolveContainedQuestionPath, dismissPlan } from "../question-transition.js";

const DismissArgsSchema = z.object({
  question: z.string().optional(),
});
export type DismissArgs = z.infer<typeof DismissArgsSchema>;

async function executeDismiss(
  ctx: CommandContext,
  args: Record<string, unknown>
): Promise<CommandResult> {
  const dismissArgs = parseCommandArgs(args, DismissArgsSchema);

  if (!dismissArgs.question) {
    return { success: false, error: "Question path is required" };
  }
  const question = dismissArgs.question;

  const contained = resolveContainedQuestionPath(ctx.boxRoot, question);
  if (!contained.ok) {
    return { success: false, error: contained.error };
  }
  const { fullPath, relativePath } = contained;

  const outcome = await withQuestionTransition({
    ctx,
    fullPath,
    questionRef: question,
    allowedStates: ["pending"],
    disallowedMessage: (state) =>
      `Question is ${state}, not pending; only a pending question can be dismissed`,
    plan: async ({ fields, content }) => ({ ok: true, plan: dismissPlan({ boxRoot: ctx.boxRoot, fullPath, fields, content }) }),
  });
  if (!outcome.ok) {
    return outcome.result;
  }

  ctx.writeLine(`Dismissed: ${relativePath}`);

  return { success: true, data: { path: relativePath } };
}

export const dismissCommand: CommandDefinition = {
  name: "dismiss",
  description: "Dismiss a pending question",
  args: [
    {
      name: "question",
      description: "Question card path (relative to box root)",
      required: true,
      type: "string",
    },
  ],
  execute: executeDismiss,
};

export { executeDismiss };
