import { answerWithAdmission } from "../../core/commands/answer.js";
import { invariant } from "../../shared/invariant.js";
/**
 * bbx answer - Answer a pending question from CLI
 *
 * Thin wrapper around the core answer command.
 */

import { Command } from "commander";
import { findBoxRoot } from "../../lib/paths/core.js";
import { createCliContext } from "../../core/command-runner.js";
import { errorMessage } from "../../shared/error-guards.js";

/**
 * Handler for answer command
 */
async function handleAnswerCommand(
  params: { questionPath: string; answerText: string; via: string }
): Promise<void> {
  try {
    const boxRoot = await findBoxRoot(process.cwd());
    invariant(boxRoot, "Not in a Bee Box");
    const ctx = createCliContext(boxRoot);

    const result = await answerWithAdmission({ ctx, args: {
      question: params.questionPath, answer: params.answerText, via: params.via,
    } });

    if (!result.success) {
      console.error(`Error: ${result.error}`);
      process.exit(1);
    }
  } catch (error) {
    console.error(`Error: ${errorMessage(error)}`);
    process.exit(1);
  }
}

/**
 * Action wrapper to handle the 3-parameter handler
 */
function actionWrapper(...args: [string, string, { via: string }]): Promise<void> {
  const [questionPath, answerText, options] = args;
  return handleAnswerCommand({ questionPath, answerText, via: options.via });
}

export const answerCommand = new Command("answer")
  .description("Answer a pending question")
  .argument("<question>", "Question card path (relative to box root)")
  .argument("<answer>", "Answer text or option ID (a, b, c, etc.); on a yes/no question, other words dismiss it and are kept as a note")
  .option("--via <source>", "Answer source: cli, web, or chat (a chat answer writes no follow-up job)", "cli")
  .action(actionWrapper);
