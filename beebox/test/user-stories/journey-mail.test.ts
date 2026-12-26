// # An email that reaches a journey's box during a wait
//
// The pieces that need no agent. The whole path (a real wait, a real sync, the box's
// agent) is what walking K-dentist exercises. See plan:field-tests-into-journeys.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { createGmailConnector } from "../../src/connectors/gmail/connector.ts";
import { FAKE_GMAIL_ENV } from "../../src/services/fake-mailbox/gate.ts";
import { emptyFakeGmailState, loadFakeGmailState, saveFakeGmailState } from "../../src/services/fake-mailbox/state-file.ts";
import { makeTmpBox } from "../helpers/test-helpers.ts";
import { addMail, confirmMail, describeMail, fillMailDates, mailEnv, mailIsWaiting, writeMailConfig } from "./journeys/mail.ts";

const at = new Date("2026-12-24T20:00:00Z");

// The journey relies on the two disagreeing: the date three days on, the weekday two.
void test("dates are filled in from the moment the email arrives", (t) => {
  t.check(fillMailDates("{{WEEKDAY:2}} {{DAY:3}}", new Date(2026, 11, 24, 12)), "Saturday 27 December");
  t.end();
});

void test("the mailbox path is absolute, because bbx runs in the box", (t) => {
  const runDir = mkdtempSync(join(tmpdir(), "bbx-journey-mail-"));
  t.teardown(() => rmSync(runDir, { recursive: true, force: true }));
  mkdirSync(join(runDir, "mail"));
  writeFileSync(join(runDir, "mail", "mailbox.json"), "{}");
  t.check(isAbsolute(String(mailEnv(relative(process.cwd(), runDir))[FAKE_GMAIL_ENV])), true);
  t.end();
});

void test("the email is added once, and the wait ends only when the box has dealt with it", async (t) => {
  const box = await makeTmpBox({ git: true });
  const runDir = mkdtempSync(join(tmpdir(), "bbx-journey-mail-"));
  t.teardown(async () => {
    delete process.env[FAKE_GMAIL_ENV];
    await box.cleanup();
    rmSync(runDir, { recursive: true, force: true });
  });
  mkdirSync(join(box.root, "_config"), { recursive: true });
  writeFileSync(join(box.root, "_config", "box.json"), JSON.stringify({ fakeNotifications: true }));
  writeMailConfig(box.root);
  box.commitAll("a walk box with mail");
  mkdirSync(join(runDir, "mail"));
  writeFileSync(join(runDir, "mail", "email.yaml"), "id: hello\nfrom: a@example.com\nto: b@example.com\nsubject: On {{DAY:1}}\nbody: Hi\n");
  await saveFakeGmailState(join(runDir, "mail", "mailbox.json"), emptyFakeGmailState());
  Object.assign(process.env, mailEnv(runDir));
  await createGmailConnector(box.root).sync();

  await addMail(runDir, at);
  // A resumed wait gets here again, later: same message, same date.
  await addMail(runDir, new Date(at.getTime() + 60_000));
  const { messages } = await loadFakeGmailState(join(runDir, "mail", "mailbox.json"));
  t.check(messages.map((m) => m.id), ["hello"]);
  t.check(await confirmMail({ box: box.root, runDir }), "the email is in the mailbox, but the box has no card for it");

  await createGmailConnector(box.root).sync();
  await box.seed("_bookkeeping/jobs/x.intake.job.card", "---\n---\n");
  t.check(await confirmMail({ box: box.root, runDir }), "the box has the email, but work is still pending: x.intake.job.card");
  t.check(mailIsWaiting(runDir), true);
  t.check(
    await describeMail({ box: box.root, runDir }),
    "in the box, but the wait did not finish; cards now: _content/inbox/email/thread-On_25_December-t-hello.attach/msg-001.email-message.card, _content/inbox/email/thread-On_25_December-t-hello.email-thread.card; pending jobs: x.intake.job.card",
  );

  rmSync(join(box.root, "_bookkeeping", "jobs", "x.intake.job.card"));
  t.check(await confirmMail({ box: box.root, runDir }), null);
  t.check(mailIsWaiting(runDir), false);
});
