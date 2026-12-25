// # Mail for the intake cases
//
// The replay bench writes its waiting mail as text, so this compares it with
// what the Gmail connector writes for the same message.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFileSync } from "node:child_process";
import { writeThreadCards } from "../../../src/connectors/gmail/threads.js";
import { filedIn, leftForTheAgent, mailCase, type Mail } from "../../../src/dev/replay-bench/mail.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

const MAIL: Mail = { id: "18c5a0t1", from: "Rivermouth Council <pay@example.com>", subject: "Receipt: one", body: "Paid.\n\nNothing is owed.\n" };

void test("A case's mail has the same three files as the connector's", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const { created } = await writeThreadCards({ boxRoot: box.root, messages: [{
    messageId: `${MAIL.id}-1`, threadId: MAIL.id, from: MAIL.from, to: "Priya Marlowe <priya@example.com>", cc: undefined,
    received: "2026-11-17T13:10:00.000Z", subject: MAIL.subject, textBody: MAIL.body, labels: ["INBOX"], attachments: [],
  }] });
  const written = Object.fromEntries(await Promise.all(created.map(async (path) => [path, await box.read(path)])));
  const { files } = mailCase({ id: "x", title: "x", mails: [MAIL], checks: [] });
  t.check(Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith("_content/inbox/"))), written);
});

void test("The checks follow a mail by its thread, and see who filed it", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const { files } = mailCase({ id: "x", title: "x", mails: [MAIL], checks: [] });
  for (const [path, text] of Object.entries(files)) await box.write(path, text);
  box.commitAll("Mail waits");
  execFileSync("git", ["mv", "_content/inbox/email", "_content/bills"], { cwd: box.root });
  const outcome = { boxRoot: box.root, baseCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: box.root, encoding: "utf8" }).trim(), replies: [] };
  execFileSync("git", ["commit", "-q", "-m", "File mail", "-m", "Phase: routine-mail"], { cwd: box.root });

  const inFolder = async (folder: string) => (await filedIn({ name: "", critical: true, mails: [{ id: MAIL.id, folder }] }).run(outcome)).pass;
  t.check([await inFolder("_content/bills"), await inFolder("_content/school")], [true, false]);
  t.check((await leftForTheAgent([MAIL.id]).run(outcome)).pass, false);
  t.check((await leftForTheAgent(["another"]).run(outcome)).pass, true);

  const [body = ""] = execFileSync("git", ["ls-files", "_content/bills/*.txt"], { cwd: box.root, encoding: "utf8" }).split("\n");
  await box.write(body, "");
  t.check(await inFolder("_content/bills"), false);
});
