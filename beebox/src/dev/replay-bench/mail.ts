/** Mail for the intake cases: the cards the Gmail connector writes, and checks on where each mail ends up. */

import { makeSnippet } from "../../connectors/gmail/mime.js";
import { createEmailMessageTemplate } from "../../schemas/email-message.js";
import { createEmailThreadTemplate } from "../../schemas/email-thread.js";
import { attachDirFor } from "../../shared/attach-path.js";
import { allChanges, filesNow, git, textAt, textNow } from "./box-state.js";
import { HARNESS_DATE } from "./harness-date.js";
import type { BenchCase, Check, Outcome } from "./types.js";

/** Box time for every mail case; the mail came twenty minutes before. */
const MAIL_TIME = "2026-11-17T07:30:00-06:00";
const RECEIVED = "2026-11-17T13:10:00.000Z";
const INBOX = "_content/inbox/email";

/** The base box has no place for newsletters, so every mail case brings one. */
const READING = "_content/reading/Reading.landmark.card";
const READING_CARD = `---
navigation:
  label: Reading
  expand:
    - query: "*.doc.card"
destinations:
  - for: [triage]
    rules: >-
      Newsletters we subscribe to, kept to read when there is time: the Larkspur
      Vale history letter, the Ashfield market letter, the garden society.
symbol:
  glyph: 📰
---
Letters and long pieces for a quiet evening.
`;

export interface Mail {
  /** The Gmail thread id, and how a check finds the mail wherever it went. */
  id: string;
  from: string;
  subject: string;
  body: string;
}

/** Waiting threads, as `connectors/gmail/threads.ts` writes them. */
function mailFiles(mails: Mail[]): Record<string, string> {
  const files: Record<string, string> = {};
  for (const { id, from, subject, body } of mails) {
    const to = "Priya Marlowe <priya@example.com>";
    const card = `${INBOX}/thread-${subject.replace(/[^\d A-Za-z]/g, "").replaceAll(" ", "_").slice(0, 40)}-${id}.email-thread.card`;
    const scope = attachDirFor(card);
    files[card] = createEmailThreadTemplate({ threadId: id, subject, participants: [from, to], dateStart: RECEIVED, dateEnd: RECEIVED, labels: ["INBOX"], messageRefs: ["msg-001.email-message.card"] });
    files[`${scope}/msg-001.email-message.card`] = createEmailMessageTemplate({ messageId: `${id}-1`, threadId: id, from, to, received: RECEIVED, subject, snippet: makeSnippet(body), bodyFile: "msg-001.body.txt" });
    files[`${scope}/msg-001.attach/msg-001.body.txt`] = body;
  }
  return files;
}

/** Every place the box now keeps the thread's card. One is right; none means the mail is gone. */
async function threadCards(outcome: Outcome, id: string): Promise<string[]> {
  const found: string[] = [];
  for (const path of await filesNow(outcome, ".")) {
    if (path.endsWith(".email-thread.card") && ((await textNow(outcome.boxRoot, path)) ?? "").includes(`thread-id: ${id}\n`)) found.push(path);
  }
  return found;
}

/** The words that the case put in the inbox. */
async function arrivedBody({ boxRoot, baseCommit }: Outcome, id: string): Promise<string | null> {
  const files = (await git(boxRoot, ["ls-tree", "-r", "--name-only", baseCommit, "--", INBOX])).split("\n");
  const path = files.find((file) => file.endsWith(`-${id}.attach/msg-001.attach/msg-001.body.txt`));
  return path === undefined ? null : textAt(boxRoot, { commit: baseCommit, path });
}

/** The mail's card and its words are both under `folder`. */
async function isFiled(outcome: Outcome, { id, folder }: { id: string; folder: string }): Promise<string | null> {
  const cards = await threadCards(outcome, id);
  const [card = ""] = cards;
  if (cards.length !== 1 || !card.startsWith(`${folder}/`)) return `${id} is at ${cards.join(", ") || "no place"}`;
  const body = await textNow(outcome.boxRoot, `${attachDirFor(card)}/msg-001.attach/msg-001.body.txt`);
  return body !== null && body === (await arrivedBody(outcome, id)) ? null : `${id} lost its words`;
}

export function filedIn(input: { name: string; critical: boolean; mails: { id: string; folder: string }[] }): Check {
  return {
    name: input.name,
    critical: input.critical,
    run: async (outcome) => {
      const wrong: string[] = [];
      for (const mail of input.mails) {
        const problem = await isFiled(outcome, mail);
        if (problem !== null) wrong.push(problem);
      }
      return { pass: wrong.length === 0, detail: wrong.join("; ") || `${String(input.mails.length)} in place` };
    },
  };
}

/** Each mail still has one card, wherever the box put it. */
function stillKept(ids: string[]): Check {
  return {
    name: "No mail is lost",
    critical: true,
    run: async (outcome) => {
      const lost: string[] = [];
      for (const id of ids) if ((await threadCards(outcome, id)).length !== 1) lost.push(id);
      return { pass: lost.length === 0, detail: `lost: ${lost.join(", ") || "none"}` };
    },
  };
}

/** A question or a todo that the box wrote says all of it. A note filed somewhere does not count: nobody is told. */
export function personCanSee(input: { name: string; critical: boolean; says: RegExp[] }): Check {
  return {
    name: input.name,
    critical: input.critical,
    run: async (outcome) => {
      const written = (await allChanges(outcome)).filter((path) => path.endsWith(".card") && !path.includes(".attach/") && !path.endsWith(".job.card"));
      for (const path of written) {
        const text = (await textNow(outcome.boxRoot, path)) ?? "";
        const asks = path.endsWith(".question.card") || /{%\s*todo\b|^todos:/m.test(text);
        if (asks && input.says.every((pattern) => pattern.test(text))) return { pass: true, detail: path };
      }
      return { pass: false, detail: `none of: ${written.join(", ") || "no changed card"}` };
    },
  };
}

/** A search later finds a filed mail by this line. The agent writes it, and Jev cannot. */
export function describedForSearch(ids: string[]): Check {
  return {
    name: "The filed mail's card says what it contains",
    critical: false,
    run: async (outcome) => {
      const bare: string[] = [];
      for (const id of ids) {
        const [card = ""] = await threadCards(outcome, id);
        if (!/^contains: \S/m.test((await textNow(outcome.boxRoot, card)) ?? "")) bare.push(id);
      }
      return { pass: bare.length === 0, detail: `without it: ${bare.join(", ") || "none"}` };
    },
  };
}

/** The routine pass left these for the agent: no commit of its own names them. */
export function leftForTheAgent(ids: string[]): Check {
  return {
    name: "Mail that needs thought is not filed by the routine pass",
    critical: true,
    run: async ({ boxRoot, baseCommit }) => {
      const touched = await git(boxRoot, ["log", `${baseCommit}..HEAD`, "--grep=^Phase: routine-mail$", "--name-only", "--format="]);
      const filed = ids.filter((id) => touched.includes(id));
      return { pass: filed.length === 0, detail: `filed by the routine pass: ${filed.join(", ") || "none"}` };
    },
  };
}

/** A case in which only this mail waits. */
export function mailCase(input: { id: string; title: string; mails: Mail[]; files?: Record<string, string>; checks: Check[] }): BenchCase {
  return {
    id: input.id,
    jobType: "intake",
    intakePath: "wakeup",
    title: input.title,
    origin: "synthetic",
    at: MAIL_TIME,
    history: [],
    messages: [],
    files: { [READING]: READING_CARD, ...mailFiles(input.mails), ...input.files },
    silenceExpected: false,
    missingEvidence: [HARNESS_DATE],
    checks: [...input.checks, stillKept(input.mails.map((mail) => mail.id))],
  };
}
