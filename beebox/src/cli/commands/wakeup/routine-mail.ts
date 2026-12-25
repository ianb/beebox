/** The `bbx wakeup` step that files routine mail, when the box's `routineMail` setting asks for it. */

import type { Connector } from "../../../connectors.js";
import { loadRoutineMail } from "../../../core/box/config.js";
import { resolveJudgeService } from "../../../core/judgment/service.js";
import { runRoutineMail } from "../../../core/triage/routine/run/core.js";
import { jevJudge, smallModelJudge, type MailJudge } from "../../../core/triage/routine/judge.js";
import { attachDirFor } from "../../../shared/attach-path.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { listUnjobbedInboxItems } from "./steps/core.js";

async function chooseJudge(boxRoot: string, choice: "small" | "jev"): Promise<MailJudge | null> {
  if (choice === "small") return smallModelJudge(boxRoot);
  // TODO(env-migration): Lazy Jev-key resolution is a feature-specific env read.
  const service = await resolveJudgeService(boxRoot, process.env);
  return service.kind === "ready" ? jevJudge(boxRoot, service.jev) : null;
}

/**
 * The waiting threads. One that a job names, by its card or by a message, is that
 * job's, also when a scoped wakeup could take it over (`takeable`).
 */
function waitingThreads({ items, held, takeable }: Awaited<ReturnType<typeof listUnjobbedInboxItems>>): string[] {
  const jobbed = [...held, ...takeable.keys()];
  return items.filter((item) => item.endsWith(".email-thread.card") && !jobbed.some((ref) => ref === item || ref.startsWith(`${attachDirFor(item)}/`)));
}

/** Whatever goes wrong here, the mail still waits in the inbox and the intake job takes it. */
export async function fileRoutineMail(boxRoot: string, options?: { connector?: Connector | undefined; judge?: MailJudge }): Promise<void> {
  const choice = await loadRoutineMail(boxRoot);
  if (choice === null) return;
  console.log("[Filing routine mail]");
  try {
    const judge = options?.judge ?? (await chooseJudge(boxRoot, choice));
    if (judge === null) {
      console.log("  Skipped: routineMail is \"jev\" and this box has no usable OpenRouter key; the intake agent takes the mail");
      return;
    }
    const cards = waitingThreads(await listUnjobbedInboxItems(boxRoot, options?.connector));
    const { filed, left } = await runRoutineMail(boxRoot, { cards, judge });
    for (const { from, to } of filed) console.log(`  ${from} → ${to}`);
    for (const { card, reason } of left) console.log(`  left for the agent: ${card} (${reason})`);
    if (filed.length + left.length === 0) console.log("  No mail waits");
  } catch (error) {
    console.warn(`  Not done, so the intake agent takes the mail: ${errorMessage(error)}`);
  } finally {
    console.log("");
  }
}
