/** Runs a mail case: the steps of `bbx wakeup` that handle new mail, with the arm's way of filing routine mail. */

import { createIntakeJobsForUnjobbed } from "../../../../cli/commands/wakeup/steps/core.js";
import { fileRoutineMail } from "../../../../cli/commands/wakeup/routine-mail.js";
import { runReactor } from "../../../../core/reactor/engine/core.js";
import { jevJudge } from "../../../../core/triage/routine/judge.js";
import { OPENROUTER_KEY_ENV, openRouterDevKey } from "../../../lib/openrouter-dev-key.js";
import type { Arm } from "../../types.js";
import type { SentTurn } from "../chat-job.js";
import { createMeteredJev, type ModelCall } from "../model-calls.js";

/** Enough to drain twenty mails: a job holds five, because a mail is two inbox items. A box takes one per wakeup, or three in a job check. */
const MAIL_CYCLES = 6;

class NoDevKeyError extends Error {
  constructor() {
    super(`a Jev arm needs ${OPENROUTER_KEY_ENV} in beebox/.env`);
    this.name = "NoDevKeyError";
  }
}

/** An agent that never ran is an error of the run, and not an answer to score. */
class MailNotHandledError extends Error {
  constructor(jobsRemaining: number) {
    super(`the intake agent failed or left ${String(jobsRemaining)} jobs`);
    this.name = "MailNotHandledError";
  }
}

async function requireDevKey(): Promise<string> {
  const key = await openRouterDevKey();
  if (key === null) throw new NoDevKeyError();
  return key;
}

/** The steps of `bbx wakeup` that handle new mail; each commits its own work. */
export async function runMailJob(boxRoot: string, { arm, jevCalls }: { arm: Arm; jevCalls: ModelCall[] }): Promise<SentTurn[]> {
  // The key stays in this process: the box's secret store, which the agent can read, holds none.
  const metered = arm.routineMail === "jev" ? createMeteredJev(await requireDevKey()) : null;
  const sentAt = Date.now();
  await fileRoutineMail(boxRoot, metered === null ? {} : { judge: jevJudge(boxRoot, metered.jev) });
  jevCalls.push(...(metered?.calls ?? []));
  await createIntakeJobsForUnjobbed(boxRoot);
  const { success, jobsRemaining } = await runReactor({ boxRoot, maxCycles: MAIL_CYCLES, skipLowPriority: true, onLog: (text) => process.stdout.write(text) });
  if (!success || jobsRemaining > 0) throw new MailNotHandledError(jobsRemaining);
  return [{ message: "", sentAt, settledMs: Date.now() - sentAt, events: [] }];
}
