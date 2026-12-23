// # The `BBX_FAKE_GMAIL` gate
//
// Email intake runs in CLI subprocesses, so a journey hands the Gmail connector
// a mailbox on disk instead of an injected service: `BBX_FAKE_GMAIL=<state file>`.
// The gate that honors it is fail-closed.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initBox } from "../../../src/core/box/structure/core.js";
import { createGmailConnector } from "../../../src/connectors/gmail/connector.js";
import { runConnectors } from "../../../src/cli/commands/wakeup/connectors.js";
import type { GmailMessage } from "../../../src/services/google-gmail-types.js";
import {
  appendMessageToState,
  emptyFakeGmailState,
  loadFakeGmailState,
  saveFakeGmailState,
} from "../../../src/services/fake-mailbox/state-file.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

const labels = [{ id: "INBOX", name: "INBOX", type: "system" }];

function message(opts: { id: string; subject: string }): GmailMessage {
  return {
    id: opts.id,
    threadId: `t-${opts.id}`,
    labelIds: ["INBOX"],
    internalDate: "1785596400000",
    snippet: `Snippet ${opts.id}`,
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "Message-ID", value: `<${opts.id}@example.com>` },
        { name: "From", value: "sender@example.com" },
        { name: "To", value: "box@example.com" },
        { name: "Subject", value: opts.subject },
      ],
      body: { data: Buffer.from(`Body ${opts.id}`).toString("base64url") },
    },
  };
}

/** A scratch directory for state files and fixtures, outside any box. */
async function scratch(): Promise<string> {
  return mkdtemp(join(tmpdir(), "bbx-fake-gmail-"));
}

/** Seed a rule that tracks anything in INBOX, so an arriving message shows up
 *  as cards rather than as a silently advanced cursor. */
const trackInbox = JSON.stringify({
  rules: [{
    name: "inbox",
    query: "label:INBOX",
    action: { type: "track", budget: { threads: 5, window: "7d" } },
  }],
});

// ## The gate refuses a box that is not a walk box
//
// `BBX_FAKE_GMAIL` against a box with no `fakeNotifications` setting throws at sync.
// It never falls back to the real Gmail service, and never warns and continues —
// silently diverting a real box's mail is the failure this gate exists to
// prevent.
void test("BBX_FAKE_GMAIL against a box that is not a walk box throws at sync", async (t) => {
  t.teardown(async () => {
    try {
      delete process.env.BBX_FAKE_GMAIL;
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const dir = await scratch();
  const statePath = join(dir, "gmail.json");
  await saveFakeGmailState(statePath, { ...emptyFakeGmailState(), labels });
  const box = await makeTmpBox({ git: true });
  await initBox(box.root);
  await box.seed("_config/connectors/gmail.json", trackInbox);
  box.commitAll("initialize box");
  process.env.BBX_FAKE_GMAIL = statePath;

  await t.checkThrows(async () => (await createGmailConnector(box.root).sync()), "FakeGmailNotPermittedError");

  // Only `true` marks a walk box here: any other value may be a real box's stray setting.

  await box.seed("_config/box.json", JSON.stringify({ fakeNotifications: false }));
  await t.checkThrows(async () => (await createGmailConnector(box.root).sync()), "FakeGmailNotPermittedError");

  // `bbx wakeup`'s connector loop absorbs sync failures so one flaky service cannot
  // stop a cycle — but this is a misconfiguration, not a failed sync, so it is a
  // `ConnectorFatalError` and the loop rethrows instead of printing a line and
  // carrying on into intake, the reactor and push.

  await t.checkThrows(async () => (await runConnectors(box.root, { connector: "gmail" })), "FakeGmailNotPermittedError");

  // Marked as a walk box, the same box syncs from the file. A first sync only
  // establishes the checkpoint and baselines the rule; the injected message then
  // arrives as cards, and nothing else does.

  await box.seed("_config/box.json", JSON.stringify({ fakeNotifications: true }));
  box.commitAll("mark as a walk box");

  t.check(await createGmailConnector(box.root).sync(), { success: true, created: [], updated: [], procedures: [] });

  await saveFakeGmailState(statePath, appendMessageToState({
    state: await loadFakeGmailState(statePath),
    message: message({ id: "arrived", subject: "Arrived" }),
  }));
  const result = await createGmailConnector(box.root).sync();
  t.check(result, {
    success: true,
    created: [
      "_content/inbox/email/thread-Arrived--arrived.attach/msg-001.email-message.card",
      "_content/inbox/email/thread-Arrived--arrived.attach/msg-001.attach/msg-001.body.txt",
      "_content/inbox/email/thread-Arrived--arrived.email-thread.card",
    ],
    updated: [],
    procedures: [],
  });

  const messageCard = result.created.find((p) => p.endsWith(".email-message.card")) ?? "";
  const card = await readFile(join(box.root, messageCard), "utf-8");
  t.check(card, `---
email:
  message-id: <arrived@example.com>
  thread-id: t-arrived
  from: sender@example.com
  to: box@example.com
  received: 2026-08-01T15:00:00.000Z
  subject: Arrived
  snippet: Body arrived
body-file:
  ref: attach/msg-001.body.txt
---
`);
});

// ## An unset env var leaves the real path alone
//
// Without `BBX_FAKE_GMAIL` the connector behaves exactly as before: a box with no
// Google access and no `googleServices.gmail` opt-in reports a skip rather than
// reaching for a fake.
void test("Without BBXFAKEGMAIL the connector behaves exactly as before:", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await initBox(box.root);
  box.commitAll("initialize box");
  t.check(await createGmailConnector(box.root).sync(), {
    success: true,
    created: [],
    updated: [],
    skipped: {
      reason: "not-allowed",
      detail: "Enable it in box settings (`googleServices.gmail` in `_config/box.json`)",
    },
  });
});
