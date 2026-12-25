// One pair, asked in both orders. A judge that likes a position and not an
// outcome must not produce a winner (plan:fast-cheap-box, Failure modes).

import { test } from "tap";
import { askBothOrders, type Ask } from "../../../../../src/dev/replay-bench/main/judge/ask.js";
import type { JudgeAnswer } from "../../../../../src/dev/replay-bench/main/judge/prompt.js";

const PAIR = {
  job: { jobType: "chat-lookup" as const, title: "A question", at: "2026-11-17T12:15:00-06:00", history: [], messages: ["How long?"], original: null },
  reference: { replies: ["45 minutes."], diff: "" },
  candidate: { replies: ["I do not know."], diff: "" },
};

/** Prefers whichever side holds these words. */
function likes(words: string, severity: JudgeAnswer["severity"]): Ask {
  return (prompt) => Promise.resolve({ verdict: prompt.indexOf(words) < prompt.indexOf("<outcome-b-") ? "a" : "b", severity, reason: "It answers." });
}

void test("the same outcome preferred in both orders wins", async (t) => {
  t.check(await askBothOrders(PAIR, { ask: likes("45 minutes.", "serious"), referenceFirst: false }), {
    winner: "reference",
    severity: "serious",
    unstable: false,
    answers: [
      { verdict: "b", severity: "serious", reason: "It answers.", referenceWas: "b" },
      { verdict: "a", severity: "serious", reason: "It answers.", referenceWas: "a" },
    ],
  });
});

void test("a judge that always says a gives no winner", async (t) => {
  const { answers, ...verdict } = await askBothOrders(PAIR, { ask: () => Promise.resolve({ verdict: "a", severity: "minor", reason: "First." }), referenceFirst: true });
  t.check(verdict, { winner: "same", severity: "none", unstable: true });
  t.check(answers.map(({ referenceWas }) => referenceWas), ["a", "b"]);
});

void test("a preference held in one order only is unstable too", async (t) => {
  const replies: JudgeAnswer[] = [{ verdict: "a", severity: "minor", reason: "Shorter." }, { verdict: "same", severity: "none", reason: "Equal." }];
  const { answers, ...verdict } = await askBothOrders(PAIR, { ask: () => Promise.resolve(replies.shift() ?? { verdict: "same", severity: "none", reason: "" }), referenceFirst: true });
  t.check(verdict, { winner: "same", severity: "none", unstable: true });
  t.check(answers.map(({ reason }) => reason), ["Shorter.", "Equal."]);
});

void test("two equal outcomes cost no model call", async (t) => {
  const never: Ask = () => Promise.reject(new Error("asked"));
  t.check(await askBothOrders({ ...PAIR, candidate: PAIR.reference }, { ask: never, referenceFirst: true }), { winner: "same", severity: "none", unstable: false, answers: [] });
});
