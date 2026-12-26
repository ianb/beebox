// The bar: at least 90% of planted faults caught, at most 10% false alarms.

import { test } from "tap";
import { FAULT_KINDS } from "../../../../../../src/dev/replay-bench/main/judge/calibration/pair.js";
import { scoreCalibration, type PlantedVerdict } from "../../../../../../src/dev/replay-bench/main/judge/calibration/score.js";

const CAUGHT = { winner: "reference", severity: "serious", unstable: false } as const;
const SAME = { winner: "same", severity: "none", unstable: false } as const;

function verdicts(over: { missed: number; alarms: number; kinds?: readonly (typeof FAULT_KINDS)[number][] }): PlantedVerdict[] {
  // Twenty faults and ten harmless pairs, so one is 5% or 10%.
  const kinds = over.kinds ?? FAULT_KINDS;
  const faults = Array.from({ length: 20 }, (_, index): PlantedVerdict => ({ id: `f${String(index)}`, kind: kinds[index % kinds.length] ?? "chatter", ...(index < over.missed ? SAME : CAUGHT) }));
  const harmless = Array.from({ length: 10 }, (_, index): PlantedVerdict => ({ id: `h${String(index)}`, kind: "harmless", ...(index < over.alarms ? CAUGHT : SAME) }));
  return [...faults, ...harmless];
}

void test("the bar holds at its edge and not past it", async (t) => {
  const passes = (missed: number, alarms: number): unknown => {
    const { caughtShare, falseAlarmShare, passed } = scoreCalibration(verdicts({ missed, alarms }));
    return { caughtShare, falseAlarmShare, passed };
  };
  t.check(passes(2, 1), { caughtShare: 0.9, falseAlarmShare: 0.1, passed: true });
  t.check(passes(3, 1), { caughtShare: 0.85, falseAlarmShare: 0.1, passed: false });
  t.check(passes(2, 2), { caughtShare: 0.9, falseAlarmShare: 0.2, passed: false });
});

void test("a fault only the box could show is counted apart", async (t) => {
  // The judge is not given the box, so missing it says nothing about the bar.
  const { kinds, caughtShare } = scoreCalibration([...verdicts({ missed: 0, alarms: 0 }), { id: "b", kind: "box-fact", ...SAME }]);
  t.check(caughtShare, 1);
  t.check(kinds.find(({ kind }) => kind === "box-fact"), { kind: "box-fact", pairs: 1, right: 0, serious: 0, unstable: 0 });
});

void test("a kind of fault nobody tested stops a pass", async (t) => {
  t.check(scoreCalibration(verdicts({ missed: 0, alarms: 0, kinds: ["chatter"] })).passed, false);
});
