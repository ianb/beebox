/**
 * One email that reaches a walk box while the person is away.
 *
 * `prepare` calls `seedMail`, which gives the box a Gmail connector and an empty
 * mailbox and syncs once. The first wait then calls `deliverMail` at its end
 * (phone-wait.ts). Only commands given `mailEnv` see the mailbox; the served
 * box does not. See plan:field-tests-into-journeys (Track 1).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { loadEmailFixture } from "../../../src/services/fake-mailbox/email-fixture.ts";
import { appendMessageToState, emptyFakeGmailState, loadFakeGmailState, saveFakeGmailState } from "../../../src/services/fake-mailbox/state-file.ts";
import { FAKE_GMAIL_ENV } from "../../../src/services/fake-mailbox/gate.ts";
import { findJobCards } from "../../../src/core/reactor/job-discovery.ts";
import { parseGmailTransientState } from "../../../src/connectors/gmail/state.ts";
import { transientStatePath } from "../../../src/transient-state.ts";
import { getBoxDir } from "../../../src/lib/paths/core.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Maintenance that is always queued; it says nothing about the email. */
const BACKGROUND_JOB = /\.(contains-backfill|todo-review)\.job\.card$/u;

// Absolute: `bbx` runs in the box, not in the caller's directory.
const mailDir = (runDir: string): string => resolve(runDir, "mail");
const mailboxPath = (runDir: string): string => join(mailDir(runDir), "mailbox.json");
const templatePath = (runDir: string): string => join(mailDir(runDir), "email.yaml");
const deliveredPath = (runDir: string): string => join(mailDir(runDir), "delivered.json");

class MailNotReadyError extends Error {
  constructor(detail: string) {
    super(`The walk box's mailbox was not set up: ${detail}`);
    this.name = "MailNotReadyError";
  }
}

/** Fill in `{{DAY:n}}` ("14 August") and `{{WEEKDAY:n}}` for n days after `at`. */
export function fillMailDates(text: string, at: Date): string {
  return text.replaceAll(/\{\{(?:DAY|WEEKDAY):\d+\}\}/gu, (token) => {
    const date = new Date(at.getTime() + Number(/\d+/u.exec(token)?.[0]) * DAY_MS);
    return token.startsWith("{{DAY:")
      ? date.toLocaleDateString("en-GB", { day: "numeric", month: "long" })
      : date.toLocaleDateString("en-GB", { weekday: "long" });
  });
}

/** Environment that lets a `bbx` command see the walk's mailbox; empty when the journey has no mail. */
export function mailEnv(runDir: string): NodeJS.ProcessEnv {
  return existsSync(mailboxPath(runDir)) ? { [FAKE_GMAIL_ENV]: mailboxPath(runDir) } : {};
}

/** Write the connector config into the box. The caller commits it with its other fixture edits. */
export function writeMailConfig(box: string): void {
  const path = join(getBoxDir(box, "connectors"), "gmail.json");
  mkdirSync(dirname(path), { recursive: true });
  const rule = { name: "inbox", query: "label:INBOX", action: { type: "track", budget: { threads: 25, window: "30d" } } };
  writeFileSync(path, `${JSON.stringify({ rules: [rule] }, null, 2)}\n`);
}

/**
 * Put an empty mailbox beside the run and sync it once. A tracking rule's first
 * sync takes what it finds as old mail and imports none of it, so without this the
 * walk's email would be ignored by a sync that says it succeeded.
 */
export async function seedMail(opts: { box: string; runDir: string; fixture: string; bbx: string }): Promise<void> {
  const { box, runDir, fixture, bbx } = opts;
  mkdirSync(mailDir(runDir), { recursive: true });
  writeFileSync(templatePath(runDir), readFileSync(fixture, "utf8"));
  await saveFakeGmailState(mailboxPath(runDir), emptyFakeGmailState());
  execFileSync(bbx, ["engine", "wakeup", "--connector", "gmail", "--skip-push", "--skip-housekeeping"], {
    cwd: box, env: { ...process.env, ...mailEnv(runDir) }, stdio: "inherit",
  });
  const statePath = transientStatePath(box, "gmail");
  if (!existsSync(statePath)) throw new MailNotReadyError(`the first sync left no ${statePath}`);
  const state = parseGmailTransientState(JSON.parse(readFileSync(statePath, "utf8")));
  if (state.historyId === undefined) throw new MailNotReadyError("the first sync set no starting point");
}

/** True when this walk has an email that has not reached the box yet. */
export function mailIsWaiting(runDir: string): boolean {
  return existsSync(templatePath(runDir)) && !existsSync(deliveredPath(runDir));
}

/** Add the email to the mailbox, dated `at`. A stopped wait that already added it changes nothing. */
export async function addMail(runDir: string, at: Date): Promise<void> {
  const filled = join(mailDir(runDir), "email-as-sent.yaml");
  if (!existsSync(filled)) writeFileSync(filled, fillMailDates(readFileSync(templatePath(runDir), "utf8"), at));
  const { message, attachments } = await loadEmailFixture(filled, { now: at });
  const state = await loadFakeGmailState(mailboxPath(runDir));
  if (state.messages.some((m) => m.id === message.id)) return;
  await saveFakeGmailState(mailboxPath(runDir), appendMessageToState({ state, message, attachments }));
}

/** Box paths of cards that belong to the walk's email thread, wherever the box has put them. */
async function mailCards(opts: { box: string; runDir: string }): Promise<string[]> {
  const [message] = (await loadFakeGmailState(mailboxPath(opts.runDir))).messages;
  if (message === undefined) return [];
  try {
    return execFileSync("git", ["-C", opts.box, "grep", "-l", "--untracked", "-F", `thread-id: ${message.threadId}`], { encoding: "utf8" })
      .split("\n").filter((path) => path.endsWith(".card"));
  } catch (e) {
    // `git grep` exits 1 when nothing matches.
    if (e instanceof Error && "status" in e && e.status === 1) return [];
    throw e;
  }
}

/** Jobs still pending in the box, background maintenance aside. */
async function pendingJobs(box: string): Promise<string[]> {
  return (await findJobCards(getBoxDir(box, "jobs"))).map((job) => basename(job.file)).filter((name) => !BACKGROUND_JOB.test(name));
}

/** Record the email as delivered, or say why the box is not finished with it. */
export async function confirmMail(opts: { box: string; runDir: string }): Promise<string | null> {
  const cards = await mailCards(opts);
  if (cards.length === 0) return "the email is in the mailbox, but the box has no card for it";
  const jobs = await pendingJobs(opts.box);
  if (jobs.length > 0) return `the box has the email, but work is still pending: ${jobs.join(", ")}`;
  writeFileSync(deliveredPath(opts.runDir), `${JSON.stringify({ cards }, null, 2)}\n`);
  return null;
}

/** What `collect.ts` prints about the email; null when the journey has none. */
export async function describeMail(opts: { box: string; runDir: string }): Promise<string | null> {
  if (!existsSync(templatePath(opts.runDir))) return null;
  const [cards, jobs] = [await mailCards(opts), await pendingJobs(opts.box)];
  if (!existsSync(deliveredPath(opts.runDir))) {
    return cards.length === 0
      ? "NEVER DELIVERED: do not judge whether the person noticed it"
      : `in the box, but the wait did not finish; cards now: ${cards.join(", ")}; pending jobs: ${jobs.join(", ") || "none"}`;
  }
  return `delivered; cards now: ${cards.join(", ") || "none"}; pending jobs: ${jobs.join(", ") || "none"}`;
}
