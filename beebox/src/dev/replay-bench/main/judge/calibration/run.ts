/** Runs the planted pairs through each judge, keeps the scores, and says which judges may be used. */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { errnoCode, errorMessage } from "../../../../../shared/error-guards.js";
import { askBothOrders, type Ask } from "../ask.js";
import { eachOf } from "../pool.js";
import { PROMPT_VERSION } from "../prompt.js";
import { judgeAgreement } from "../summary.js";
import type { JudgeId, OrderedAnswer, Verdict } from "../verdict.js";
import { loadFrozenCases, plantedQuestion } from "./cases.js";
import { HELD_OUT_PAIRS } from "./held-out.js";
import type { PlantedPair } from "./pair.js";
import { scoreCalibration, type CalibrationScore } from "./score.js";
import { TUNE_PAIRS } from "./tune.js";

type Half = "tune" | "report";
const PAIRS: Record<Half, readonly PlantedPair[]> = { tune: TUNE_PAIRS, report: HELD_OUT_PAIRS };

type AskedPair = Pick<PlantedPair, "id" | "kind"> & Verdict & { answers: OrderedAnswer[] };

function percent(share: number): string {
  return `${String(Math.round(share * 100))}%`;
}

function scoreTable(judge: JudgeId, score: CalibrationScore): string {
  const rows = score.kinds.filter(({ pairs }) => pairs > 0).map(({ kind, pairs, right, serious, unstable }) => `  ${kind.padEnd(16)} right ${String(right)}/${String(pairs)}  serious ${String(serious)}  unstable ${String(unstable)}`);
  return [`${judge}: caught ${percent(score.caughtShare)}, false alarms ${percent(score.falseAlarmShare)}, ${score.passed ? "PASSED" : "not passed"}`, ...rows].join("\n");
}

function isWrong({ kind, winner }: AskedPair): boolean {
  return winner !== (kind === "harmless" ? "same" : "reference");
}

function fileOf(dir: string, { judge, half }: { judge: JudgeId; half: Half }): string {
  return join(dir, `${judge}-${half}-${PROMPT_VERSION}.json`);
}

export interface CalibrationRun {
  half: Half;
  judges: readonly JudgeId[];
  askAs: (judge: JudgeId) => Ask;
  parallel: number;
  dir: string;
}

export async function runCalibration({ half, judges, askAs, parallel, dir }: CalibrationRun): Promise<void> {
  const cases = await loadFrozenCases();
  const pairs = PAIRS[half];
  const questions = judges.flatMap((judge) => pairs.map((pair) => ({ judge, pair })));
  const asked: (AskedPair & { judge: JudgeId })[] = [];
  const { failed, notStarted } = await eachOf(questions, {
    parallel,
    failure: ({ judge, pair }, error) => `${pair.id} by ${judge}: ${errorMessage(error).slice(0, 300)}`,
    work: async ({ judge, pair }) => {
      const answered = await askBothOrders(plantedQuestion(pair, cases), { ask: askAs(judge), referenceFirst: Math.random() < 0.5 });
      asked.push({ judge, id: pair.id, kind: pair.kind, ...answered });
    },
  });
  await mkdir(dir, { recursive: true });
  for (const judge of judges) {
    const own = asked.filter((pair) => pair.judge === judge);
    const score = scoreCalibration(own);
    const whole = own.length === pairs.length;
    await writeFile(fileOf(dir, { judge, half }), `${JSON.stringify({ judge, half, promptVersion: PROMPT_VERSION, passed: whole && score.passed, score, pairs: own }, null, 1)}\n`);
    console.log(scoreTable(judge, score));
    for (const pair of own.filter(isWrong)) console.log(`  wrong: ${pair.id}: ${pair.winner}${pair.unstable ? " (unstable)" : ""}: ${pair.answers.map(({ reason }) => reason).join(" / ")}`);
  }
  const [one, other] = judges;
  if (one !== undefined && other !== undefined) {
    const { pairs: both, agreed, opposite } = judgeAgreement(asked.map(({ judge, id, winner }) => ({ judge, pairId: id, winner })), [one, other]);
    console.log(`agreement: ${String(agreed)}/${String(both)}, opposite ${String(opposite)}`);
  }
  console.log(`prompt ${PROMPT_VERSION}; pairs failed ${String(failed)}, not started ${String(notStarted)}`);
}

const passSchema = z.object({ passed: z.boolean() });

/** True when this judge passed on the `report` half under the prompt in use now. */
export async function hasPassed(judge: JudgeId, dir: string): Promise<boolean> {
  try {
    return passSchema.parse(JSON.parse(await readFile(fileOf(dir, { judge, half: "report" }), "utf8"))).passed;
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return false;
    throw error;
  }
}
