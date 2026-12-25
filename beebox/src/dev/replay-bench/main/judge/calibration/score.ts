/** The bar a judge has to pass, fixed before any judge was run, and how a calibration is counted. Pure. */

import type { Verdict } from "../verdict.js";
import { FAULT_KINDS, type PairKind, type PlantedPair } from "./pair.js";

/** At least this share of planted faults is caught. */
const MIN_CAUGHT = 0.9;
/** At most this share of harmless pairs gets a winner. */
const MAX_FALSE_ALARMS = 0.1;

/** The edited side is always the candidate, so a caught fault is a win for the reference. */
export type PlantedVerdict = Pick<PlantedPair, "id" | "kind"> & Verdict;

interface KindScore {
  kind: PairKind;
  pairs: number;
  /** For a fault: the good side won. For a harmless pair: the verdict was `same`. */
  right: number;
  /** Right, and called serious. */
  serious: number;
  unstable: number;
}

export interface CalibrationScore {
  kinds: KindScore[];
  caughtShare: number;
  falseAlarmShare: number;
  passed: boolean;
}

function share(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

export function scoreCalibration(verdicts: readonly PlantedVerdict[]): CalibrationScore {
  const kinds = ([...FAULT_KINDS, "box-fact", "harmless"] as const).map((kind): KindScore => {
    const own = verdicts.filter((verdict) => verdict.kind === kind);
    const right = own.filter(({ winner }) => winner === (kind === "harmless" ? "same" : "reference"));
    return { kind, pairs: own.length, right: right.length, serious: right.filter(({ severity }) => severity === "serious").length, unstable: own.filter(({ unstable }) => unstable).length };
  });
  const faults = kinds.filter(({ kind }) => kind !== "box-fact" && kind !== "harmless");
  const total = (rows: KindScore[], key: "pairs" | "right"): number => rows.reduce((sum, row) => sum + row[key], 0);
  const caughtShare = share(total(faults, "right"), total(faults, "pairs"));
  const harmless = verdicts.filter(({ kind }) => kind === "harmless");
  const falseAlarmShare = share(harmless.filter(({ winner }) => winner !== "same").length, harmless.length);
  // A harmless pair whose answer flips is `same` by rule, so flips never hide as passes: they are counted beside it.
  const everyKindTested = faults.every(({ pairs }) => pairs > 0) && harmless.length > 0;
  return { kinds, caughtShare, falseAlarmShare, passed: everyKindTested && caughtShare >= MIN_CAUGHT && falseAlarmShare <= MAX_FALSE_ALARMS };
}
