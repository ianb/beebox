// # Routine mail
//
// `bbx wakeup` can file mail that only needs a place, before the intake agent
// sees it (`docs/triage.md`, "Routine mail"). The judge is a stub here; what
// is under test is which mail it is asked about, what moves, and what stays.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFileSync } from "node:child_process";
import { chmodSync, symlinkSync } from "node:fs";
import { toJSONSchema } from "zod";
import { fileRoutineMail } from "../../../../../src/cli/commands/wakeup/routine-mail.js";
import { createGmailConnector } from "../../../../../src/connectors/gmail/connector.js";
import { writeThreadCards } from "../../../../../src/connectors/gmail/threads.js";
import type { FetchedMessage } from "../../../../../src/connectors/gmail/mime.js";
import { runRoutineMail } from "../../../../../src/core/triage/routine/run/core.js";
import { answerSchema, jevJudge, type MailJudge } from "../../../../../src/core/triage/routine/judge.js";
import { createFakeJev } from "../../../../../src/services/jev.js";
import { consoleLines } from "../../../../helpers/console-lines.js";
import { makeTmpBox, type TmpBox } from "../../../../helpers/test-helpers.js";

const landmark = (extra: string) => `---\nnavigation:\n  label: A place\ndestinations:\n  - for: [triage]\n    rules: What belongs here.\n${extra}---\n`;

function message(id: string, extra?: Partial<FetchedMessage>): FetchedMessage {
  return {
    messageId: `${id}-1`, threadId: id, from: "Rivermouth Council <pay@example.com>", to: "priya@example.com", cc: undefined,
    received: "2026-11-17T13:10:00.000Z", subject: `Mail ${id}`, textBody: `The words of ${id}.`, labels: ["INBOX"], attachments: [], ...extra,
  };
}

async function mailBox(t: Test, messages: FetchedMessage[]): Promise<{ box: TmpBox; cards: string[] }> {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await box.write("_content/bills/Bills.landmark.card", landmark(""));
  await box.write("_content/tax/Tax.landmark.card", landmark("    procedure:\n      ref: /_config/procedures/tax.procedure.card\n"));
  const { created } = await writeThreadCards({ boxRoot: box.root, messages });
  box.commitAll("Mail arrives");
  return { box, cards: created.filter((path) => path.endsWith(".email-thread.card")).toSorted() };
}

/** Files every mail in the named destination. */
function filesIn(name: string): MailJudge {
  return async (_mail, { destinations }) => {
    const destination = destinations.find((candidate) => candidate.name === name);
    if (destination === undefined) return { kind: "leave", reason: "no such place" };
    return { kind: "file", destination, reason: "A receipt.", contains: "Receipt RC-1.", model: "stub" };
  };
}

const git = (box: TmpBox, ...args: string[]) => execFileSync("git", args, { cwd: box.root, encoding: "utf8" }).trim();
const mailIn = async (box: TmpBox, dir: string) => (await box.list(dir)).split("\n").filter((path) => /\.(?:card|txt)$/.test(path) && !path.endsWith(".landmark.card"));

void test("A routine mail moves whole, in a commit of its own that says why", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  const result = await runRoutineMail(box.root, { cards, judge: filesIn("bills") });

  t.check(result, { filed: [{ from: "_content/inbox/email/thread-Mail_aaaa1111-aaaa1111.email-thread.card", to: "_content/bills/thread-Mail_aaaa1111-aaaa1111.email-thread.card" }], left: [] });
  t.check(await box.read("_content/bills/thread-Mail_aaaa1111-aaaa1111.attach/msg-001.attach/msg-001.body.txt"), "The words of aaaa1111.");
  t.check((await box.read("_content/bills/thread-Mail_aaaa1111-aaaa1111.email-thread.card")).split("\n").filter((line) => line.startsWith("contains:")), ["contains: Receipt RC-1."]);
  t.check(git(box, "log", "-1", "--format=%B"), `File mail: Mail aaaa1111 (bills)

A receipt.

Triggered-By: bbx wakeup
Phase: routine-mail
Destination: /_content/bills/Bills.landmark.card
Judged-By: stub`);
  t.check(git(box, "status", "--porcelain"), "");
});

void test("Mail stays for the agent when filing is not the whole job, or cannot be judged", async (t) => {
  const pdf = { filename: "statement.pdf", contentType: "application/pdf", size: 3, content: Buffer.from("pdf") };
  const { box, cards } = await mailBox(t, [message("attached", { attachments: [pdf] }), message("toolong1", { textBody: "word ".repeat(6000) }), message("plain001")]);
  const asked: string[] = [];
  const judge: MailJudge = async (mail, instructions) => {
    asked.push(mail.subject);
    return filesIn("tax")(mail, instructions);
  };
  const { filed, left } = await runRoutineMail(box.root, { cards, judge });

  t.check({ filed, asked, reasons: left.map(({ reason }) => reason.replace(/^.*\.card: /, "")).toSorted() }, {
    filed: [],
    asked: ["Mail plain001"],
    reasons: ["30124 characters is too long to judge in one call", "it has an attachment, which the agent must open", "tax has a procedure of its own"],
  });
  t.check(git(box, "status", "--porcelain"), "");
});

void test("A judge that keeps failing is not asked about the rest", async (t) => {
  const { box, cards } = await mailBox(t, Array.from({ length: 9 }, (_, index) => message(`mail000${String(index)}`)));
  const { left } = await runRoutineMail(box.root, { cards, judge: async () => { throw new TypeError("no login"); } });
  // Four are in flight at once, so a few more than three can be asked, but never the ninth.
  t.check(left.find(({ card }) => card === cards[8])?.reason, "not judged: the judge failed too often in this run");
  t.check(left.map(({ card }) => card).toSorted(), cards);
});

void test("A refused commit puts the mail back, and an occupied place is not touched", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  await box.write(".git/hooks/pre-commit", "#!/bin/sh\nexit 1\n");
  chmodSync(box.path(".git/hooks/pre-commit"), 0o755);
  const before = await box.read(cards[0] ?? "");
  t.check((await runRoutineMail(box.root, { cards, judge: filesIn("bills") })).filed, []);
  t.check(await box.read(cards[0] ?? ""), before);
  t.check(await mailIn(box, "_content/bills"), []);
  t.check(git(box, "status", "--porcelain"), "");

  await box.write("_content/bills/thread-Mail_aaaa1111-aaaa1111.attach/old.txt", "older");
  const { left } = await runRoutineMail(box.root, { cards, judge: filesIn("bills") });
  t.check(left.map(({ reason }) => reason), ["not moved: _content/bills/thread-Mail_aaaa1111-aaaa1111.attach is already there"]);
  t.check(await box.read(cards[0] ?? ""), before);
});

void test("A mail that a document links to stays, and the document is not touched", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111"), message("bbbb2222")]);
  const [linked = "", free = ""] = cards;
  const notes = `Priya is still writing. See [the mail](/${linked}).\n`;
  await box.write("_content/notes/Plans.md", notes);
  const { filed, left } = await runRoutineMail(box.root, { cards, judge: filesIn("bills") });
  t.check(filed.map(({ from }) => from), [free]);
  t.check(left, [{ card: linked, reason: "not moved: _content/notes/Plans.md would have to change, because of a link to this mail" }]);
  t.check(await box.read("_content/notes/Plans.md"), notes);
  t.check(git(box, "status", "--porcelain"), "?? _content/notes/");
});

void test("An edit made while the commit is refused goes back with the mail", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  const [card = ""] = cards;
  await box.write(".git/hooks/pre-commit", "#!/bin/sh\necho 'A line from Priya.' >> _content/bills/thread-Mail_aaaa1111-aaaa1111.email-thread.card\nexit 1\n");
  chmodSync(box.path(".git/hooks/pre-commit"), 0o755);
  const warnings = consoleLines(t, "warn");
  t.check((await runRoutineMail(box.root, { cards, judge: filesIn("bills") })).filed, []);
  t.check((await box.read(card)).trimEnd().split("\n").at(-1), "A line from Priya.");
  t.check(await box.read(card.replace(".email-thread.card", ".attach/msg-001.attach/msg-001.body.txt")), "The words of aaaa1111.");
  t.check(await mailIn(box, "_content/bills"), []);
  t.check(warnings(), ["[routine-mail] _content/bills/thread-Mail_aaaa1111-aaaa1111.email-thread.card was edited while its commit was refused; the edit is kept"]);
});

void test("A rule written while the mail was judged stops the filing", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111"), message("bbbb2222")]);
  const judge: MailJudge = async (mail, instructions) => {
    await box.write("_config/intake.guide.card", "---\ntype: guide\napplies-to: Mail\nactions:\n  - name: Ask\n    when: Always\n    instructions: Ask Priya before it is filed\n---\n");
    return filesIn("bills")(mail, instructions);
  };
  const { filed, left } = await runRoutineMail(box.root, { cards, judge });
  t.check([filed, left.map(({ reason }) => reason)], [[], ["the filing rules changed after it was judged", "the filing rules changed after it was judged"]]);
});

void test("The wakeup step runs only when the box asks, and leaves mail that a job holds", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111"), message("bbbb2222")]);
  await fileRoutineMail(box.root, { judge: filesIn("bills") });
  t.check(await mailIn(box, "_content/bills"), []);

  // The job holds only a message of the second thread; the thread is still that job's work.
  const held = (cards[1] ?? "").replace(".email-thread.card", ".attach/msg-001.email-message.card");
  await box.write("_bookkeeping/jobs/2026-11-17T07-00-00-inbox.intake.job.card", `---\ndescription: Triage 1 inbox item\nitems:\n  - ref: ${held}\n---\n`);
  await box.write("_config/box.json", JSON.stringify({ routineMail: "small" }));
  await fileRoutineMail(box.root, { judge: filesIn("bills") });
  const threads = async (dir: string) => (await mailIn(box, dir)).filter((path) => path.endsWith(".email-thread.card")).map((path) => path.split("/").at(-1));
  t.check([await threads("_content/bills"), await threads("_content/inbox/email")], [["thread-Mail_aaaa1111-aaaa1111.email-thread.card"], ["thread-Mail_bbbb2222-bbbb2222.email-thread.card"]]);
});

void test("A scoped wakeup leaves mail that another connector's job names", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  await box.write("_bookkeeping/jobs/2026-11-17T07-00-00-inbox.intake.job.card", `---\ndescription: Triage 1 inbox item\nitems:\n  - ref: ${cards[0] ?? ""}\n---\n`);
  await box.write("_config/box.json", JSON.stringify({ routineMail: "small" }));
  const gmail = createGmailConnector(box.root);
  await fileRoutineMail(box.root, { connector: gmail, judge: filesIn("bills") });
  t.check([gmail.name, await mailIn(box, "_content/bills")], ["gmail", []]);
});

void test("The judge reads an intake action that no rule names", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  await box.write("_config/intake.guide.card", "---\ntype: guide\napplies-to: Mail\nactions:\n  - name: Ask\n    when: Mail comes from the school\n    instructions: Ask Priya before it is filed\n---\n");
  let policy = "";
  await runRoutineMail(box.root, { cards, judge: async (_mail, instructions) => { ({ policy } = instructions); return { kind: "leave", reason: "" }; } });
  t.check(policy.split("\n").filter((line) => /school|Priya/.test(line)), ["**When:** Mail comes from the school", "Ask Priya before it is filed"]);
});

void test("Jev files only on a clear answer to all three questions", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  const outcome = async (place: number, unsure: { needsMore: number; personal: number }) => {
    const jev = createFakeJev({ answers: (name, { question }) => {
      if (question.type !== "choice") return { type: "noul", probability: name === "personal" ? unsure.personal : unsure.needsMore };
      const [first = "", ...rest] = Object.keys(question.criteria);
      return { type: "choice", choice: first, confidence: place, probabilities: { [first]: place, ...Object.fromEntries(rest.map((key) => [key, (1 - place) / rest.length])) } };
    } });
    const judge = jevJudge(box.root, jev);
    let kind = "";
    await runRoutineMail(box.root, { cards, judge: async (mail, instructions) => { ({ kind } = await judge(mail, instructions)); return { kind: "leave", reason: "" }; } });
    return kind;
  };
  t.check([await outcome(0.95, { needsMore: 0.05, personal: 0.05 }), await outcome(0.6, { needsMore: 0.05, personal: 0.05 }), await outcome(0.95, { needsMore: 0.5, personal: 0.05 }), await outcome(0.95, { needsMore: 0.05, personal: 0.5 })], ["file", "leave", "leave", "leave"]);
});

void test("Every engine accepts the small model's answer shape", (t) => {
  const schema = toJSONSchema(answerSchema(["bills"]));
  t.check(schema.required?.toSorted(), Object.keys(schema.properties ?? {}).toSorted());
  t.end();
});

void test("A card that cannot be read when the commit is refused still goes back to the inbox", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  const [card = ""] = cards;
  await box.write(".git/hooks/pre-commit", "#!/bin/sh\nchmod 000 _content/bills/thread-Mail_aaaa1111-aaaa1111.email-thread.card\nexit 1\n");
  chmodSync(box.path(".git/hooks/pre-commit"), 0o755);
  const warnings = consoleLines(t, "warn");
  t.check((await runRoutineMail(box.root, { cards, judge: filesIn("bills") })).filed, []);
  t.check(await mailIn(box, "_content/bills"), []);
  chmodSync(box.path(card), 0o644);
  t.check((await box.read(card)).split("\n").filter((line) => line.startsWith("contains:")), ["contains: Receipt RC-1."]);
  t.check(warnings().filter((line) => line.includes("cannot be read back")).map((line) => line.split(":")[0]), ["[routine-mail] _content/bills/thread-Mail_aaaa1111-aaaa1111.email-thread.card cannot be read back; it goes to the inbox as it is"]);
});

void test("A link to another document among the attachments is not written through", async (t) => {
  const { box, cards } = await mailBox(t, [message("aaaa1111")]);
  const notes = "See [the other page](./Other.md).\n";
  await box.write("_content/notes/Plans.md", notes);
  await box.write("_content/notes/Other.md", "Other.\n");
  symlinkSync(box.path("_content/notes/Plans.md"), box.path((cards[0] ?? "").replace(".email-thread.card", ".attach/plans.md")));
  t.check((await runRoutineMail(box.root, { cards, judge: filesIn("bills") })).left, []);
  t.check(await box.read("_content/notes/Plans.md"), notes);
});
