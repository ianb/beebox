/**
 * Files routine mail without an agent session (plan:fast-cheap-box, Track 6).
 *
 * Runs in `bbx wakeup` before the intake jobs are made, only when the box sets
 * `routineMail`. It takes easy mail away from the intake agent and does nothing
 * else: a mail it cannot read, judge or move stays in the inbox, and the intake
 * job takes it as if this step did not exist.
 */

import { isDeepStrictEqual } from "node:util";
import { readConfigGuides } from "../../../docs-gen/config-cards/core.js";
import { errorMessage } from "../../../../shared/error-guards.js";
import { compileInstructionSnapshot, type InstructionSnapshot } from "../../snapshot.js";
import { fileMail } from "./file.js";
import type { MailJudge, MailVerdict } from "../judge.js";
import { readWaitingMail, type WaitingMail } from "../mail.js";

/** Judgments in flight at once. */
const AT_ONCE = 4;
/** After this many failures in a row the judge is down, and more calls only delay the wakeup. */
const FAILURES_TO_STOP = 3;

export interface RoutineMailResult {
  filed: { from: string; to: string }[];
  /** Mail left for the agent, with the reason. */
  left: { card: string; reason: string }[];
}

type Judged = { mail: WaitingMail; verdict: MailVerdict } | { unread: string };

/** Read and judge every mail, a few at once. */
async function judgeAll(boxRoot: string, { cards, judge, instructions }: { cards: string[]; judge: MailJudge; instructions: InstructionSnapshot }): Promise<Map<string, Judged>> {
  const judged = new Map<string, Judged>();
  const waiting = [...cards];
  let failures = 0;
  const judgeOne = async (card: string): Promise<Judged> => {
    let mail: WaitingMail;
    try {
      mail = await readWaitingMail(boxRoot, card);
    } catch (error) {
      return { unread: errorMessage(error) };
    }
    if (failures >= FAILURES_TO_STOP) return { unread: "not judged: the judge failed too often in this run" };
    try {
      const verdict = await judge(mail, instructions);
      failures = 0;
      return { mail, verdict };
    } catch (error) {
      failures += 1;
      return { unread: errorMessage(error) };
    }
  };
  const worker = async (): Promise<void> => {
    for (let card = waiting.shift(); card !== undefined; card = waiting.shift()) judged.set(card, await judgeOne(card));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return judged;
}

/** The new path, or the reason that the mail stays for the agent. */
async function settle(boxRoot: string, { judged, rulesChanged }: { judged: Judged; rulesChanged: boolean }): Promise<{ to: string } | { reason: string }> {
  if ("unread" in judged) return { reason: judged.unread };
  const { mail, verdict } = judged;
  if (verdict.kind === "leave") return { reason: verdict.reason };
  if (rulesChanged) return { reason: "the filing rules changed after it was judged" };
  // Its landmark says that a procedure handles what arrives there, so moving is not the whole job.
  if (verdict.destination.procedureRef !== null) return { reason: `${verdict.destination.name} has a procedure of its own` };
  try {
    return { to: await fileMail(boxRoot, { mail, verdict }) };
  } catch (error) {
    return { reason: `not moved: ${errorMessage(error)}` };
  }
}

/**
 * The landmarks' rules as written, since compiled ones need an agent whenever a
 * landmark changes, with the guides exactly as the intake agent reads them: the
 * snapshot's own policy leaves out an action that no rule names.
 */
async function loadInstructions(boxRoot: string): Promise<InstructionSnapshot> {
  const snapshot = await compileInstructionSnapshot(boxRoot, { raw: true });
  const guides = (await readConfigGuides(boxRoot)).guides.filter(({ summary }) => summary.name === "intake" || summary.jobTypes.includes("intake-job"));
  return { ...snapshot, policy: [snapshot.policy, ...guides.map(({ compiled }) => compiled)].join("\n\n") };
}

export async function runRoutineMail(boxRoot: string, { cards, judge }: { cards: string[]; judge: MailJudge }): Promise<RoutineMailResult> {
  const result: RoutineMailResult = { filed: [], left: [] };
  if (cards.length === 0) return result;
  const instructions = await loadInstructions(boxRoot);
  if (instructions.destinations.length === 0) return { filed: [], left: cards.map((card) => ({ card, reason: "no landmark takes what arrives" })) };
  const verdicts = await judgeAll(boxRoot, { cards, judge, instructions });
  // The calls take a while, and the owner can write "ask me first" meanwhile.
  const { policy, destinations } = await loadInstructions(boxRoot);
  const rulesChanged = !isDeepStrictEqual({ policy, destinations }, { policy: instructions.policy, destinations: instructions.destinations });
  // One at a time: each filing is a commit.
  for (const [card, judged] of verdicts) {
    const outcome = await settle(boxRoot, { judged, rulesChanged });
    if ("to" in outcome) result.filed.push({ from: card, to: outcome.to });
    else result.left.push({ card, reason: outcome.reason });
  }
  return result;
}
