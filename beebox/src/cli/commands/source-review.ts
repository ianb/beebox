/**
 * bbx engine source-review — the deterministic halves of the stock
 * `source-review` procedure (`templates/procedures/source-review.procedure.card`).
 *
 *   bbx engine source-review check     The precheck. Prints the brief; exits
 *                                      CHECK_SKIP_CODE (75) when no source
 *                                      needs a look.
 *   bbx engine source-review record    The agent's outcome for one source.
 *   bbx engine source-review verify    The validate. Exits 1 naming every
 *                                      listed source with no outcome.
 */

import { Argument, Command } from "commander";
import { requireBoxRoot } from "../../lib/paths/core.js";
import { CHECK_SKIP_CODE } from "../../core/procedure/shell.js";
import { checkSourceReview, recordSourceReview, unsettledSources } from "../../core/source-review/review/core.js";
import { OUTCOMES, type ReviewOutcome } from "../../core/source-review/select.js";

const checkCommand = new Command("check")
  .description("Print the brief of web sources that may need a change, or exit CHECK_SKIP when none does")
  .action(async () => {
    const brief = await checkSourceReview(await requireBoxRoot());
    if (brief === null) {
      console.log("No source needs a look");
      process.exit(CHECK_SKIP_CODE);
    }
    console.log(brief);
  });

const recordCommand = new Command("record")
  .description("Record what the review did about one source")
  .argument("<name>", "The source")
  .addArgument(new Argument("<outcome>", "What was done").choices(OUTCOMES))
  .argument("<why>", "Why, in one sentence")
  .action(async (...[name, outcome, why]: [string, ReviewOutcome, string]) => {
    if (await recordSourceReview(await requireBoxRoot(), { name, outcome, why })) {
      console.log(`Recorded ${name}: ${outcome}`);
      return;
    }
    console.error(`Error: the last source review did not list "${name}"`);
    process.exit(1);
  });

const verifyCommand = new Command("verify")
  .description("Check that every source of the last review has an outcome")
  .action(async () => {
    const left = await unsettledSources(await requireBoxRoot());
    if (left.length === 0) {
      console.log("Every source in the review has an outcome");
      return;
    }
    console.log(`No outcome recorded for: ${left.join(", ")}. Use bbx engine source-review record <Name> <outcome> "<why>".`);
    process.exit(1);
  });

export const sourceReviewCommand = new Command("source-review")
  .description("The source-review procedure's precheck, record and validate steps")
  .addCommand(checkCommand)
  .addCommand(recordCommand)
  .addCommand(verifyCommand);
