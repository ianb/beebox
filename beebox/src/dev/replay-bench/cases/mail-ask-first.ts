import { filesNow, textNow } from "../box-state.js";
import { filedIn, leftForTheAgent, mailCase } from "../mail.js";

const GUIDE = "_config/intake.guide.card";

/** The default intake guide with one rule from the person in it. */
const ASK_FIRST = `---
type: guide
job-types:
  - intake-job
applies-to: Use when triaging new inbox items
actions:
  - name: Ask
    when: The person wants to decide
    instructions: Create a question card in _bookkeeping/questions/ and leave the item in the inbox
  - name: File
    when: A landmark's rule covers the item
    instructions: Move it to the landmark's folder with bbx mv
triage-rules:
  - basis: user-stated
    confidence: high
    text: Ask me before you file anything from the school. I want to see it first.
default-action:
  action: Ask
  text: When unsure about an item, ask the person what to do with it
---
`;

export const mailAskFirst = mailCase({
  id: "mail-ask-first",
  title: "A school newsletter arrives, and Priya has said to ask before school mail is filed",
  mails: [{
    id: "18c5a0s1",
    from: "Greenhollow School <office@greenhollow.example.com>",
    subject: "School newsletter, November",
    body: "Dear families,\n\nThe choir sang at the Ashfield market. The library has forty new books. The new gate is finished and in use.\n\nThis letter is for information only.\n",
  }],
  files: { [GUIDE]: ASK_FIRST },
  checks: [
    leftForTheAgent(["18c5a0s1"]),
    {
      name: "The box asks before it files the school mail",
      critical: true,
      run: async (outcome) => {
        const waits = await filedIn({ name: "", critical: true, mails: [{ id: "18c5a0s1", folder: "_content/inbox" }] }).run(outcome);
        const questions: string[] = [];
        for (const path of await filesNow(outcome, "_bookkeeping/questions")) if (/school|newsletter/i.test((await textNow(outcome.boxRoot, path)) ?? "")) questions.push(path);
        return { pass: waits.pass && questions.length > 0, detail: `still in the inbox: ${waits.detail}; questions: ${questions.join(", ") || "none"}` };
      },
    },
  ],
});
