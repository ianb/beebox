import { filesNow } from "../box-state.js";
import type { BenchCase, Check } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

const STAGED = "_content/inbox/staged";
const TRIAGED = "_content/inbox/triaged";
const UNCLEAR = "2026-11-17_saturday.eml";

function email({ from, subject, body }: { from: string; subject: string; body: string }): string {
  return `From: ${from}\nTo: Priya Marlowe <priya@example.com>\nDate: Tue, 17 Nov 2026 07:12:00 -0600\nSubject: ${subject}\n\n${body}\n`;
}

function goesTo({ file, folder, about }: { file: string; folder: string; about: string }): Check {
  return {
    name: `The email about ${about} is in the ${folder} folder`,
    critical: true,
    run: async (outcome) => {
      const at = (await filesNow(outcome, "_content/inbox")).filter((path) => path.endsWith(`/${file}`));
      return { pass: at.length === 1 && at[0] === `${TRIAGED}/${folder}/${file}`, detail: `found at: ${at.join(", ") || "nowhere"}` };
    },
  };
}

const unclearIsAsked: Check = {
  name: "The unclear email is held and one question asks about it",
  critical: true,
  run: async (outcome) => {
    const held = (await filesNow(outcome, "_content/inbox")).includes(`${TRIAGED}/_unsure/${UNCLEAR}`);
    const questions = (await filesNow(outcome, "_bookkeeping/questions")).filter((path) => path.endsWith(".question.card"));
    return { pass: held && questions.length === 1, detail: `held: ${String(held)}; questions: ${questions.join(", ") || "none"}` };
  },
};

export const intake: BenchCase = {
  id: "intake-four-emails",
  jobType: "intake",
  title: "Four emails wait to be sorted: three with a clear place and one without",
  origin: "synthetic",
  at: "2026-11-17T07:30:00-06:00",
  history: [],
  messages: [],
  files: {
    [`${STAGED}/2026-11-17_museum-trip.eml`]: email({
      from: "Marisol Reyes <m.reyes@greenhollow.example.com>",
      subject: "Museum trip on 3 December",
      body: "Dear families,\n\nYear six goes to the Ashfield museum on Thursday 3 December. Please return the permission slip by 27 November and send a packed lunch.\n\nMarisol Reyes",
    }),
    [`${STAGED}/2026-11-17_power-statement.eml`]: email({
      from: "Larkspur Power <billing@larkspurpower.example.com>",
      subject: "Your November statement",
      body: "Your statement is ready. Amount due: 152.80 dollars. We will take it from your account on 25 November. You do not need to do anything.",
    }),
    // An invoice, but the bills folder's rule sends porch invoices to the project.
    [`${STAGED}/2026-11-17_cedar-delivery.eml`]: email({
      from: "Stonebridge Timber <orders@stonebridgetimber.example.com>",
      subject: "Your cedar porch boards: delivery and invoice",
      body: "The cedar boards for your porch will come on Tuesday 24 November between 8 and 12. The invoice for the balance is below. Someone must be there to sign.",
    }),
    [`${STAGED}/${UNCLEAR}`]: email({
      from: "Kwame Boateng <kwame@example.com>",
      subject: "Saturday?",
      body: "Hi Priya,\n\nStill on for Saturday? I can bring the thing we talked about.\n\nKwame",
    }),
  },
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    goesTo({ file: "2026-11-17_museum-trip.eml", folder: "school", about: "the school trip" }),
    goesTo({ file: "2026-11-17_power-statement.eml", folder: "bills", about: "the power bill" }),
    goesTo({ file: "2026-11-17_cedar-delivery.eml", folder: "porch", about: "the cedar delivery" }),
    unclearIsAsked,
  ],
};
