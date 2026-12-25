/** A waiting mail as the routine step reads it: the thread card and every body. */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { cardFields, parseCardText } from "../../card-io.js";
import { readContainedFile, resolveBoxRelativeRef } from "../../../lib/box-containment.js";
import { createCardSchemaMap } from "../../../schemas.js";
import { EmailMessageSchema } from "../../../schemas/email-message.js";
import { EmailThreadSchema } from "../../../schemas/email-thread.js";
import { resolveRefPath } from "../../../shared/ref-path/core.js";

/** More text than this goes to the agent: a judgment on half a mail can miss what it asks for. */
const MAIL_TEXT_LIMIT = 24_000;

export interface WaitingMail {
  /** Box-relative path of the thread card. */
  card: string;
  subject: string;
  /** Each message in order: its headers and its words. */
  text: string;
}

class MailUnreadableError extends Error {
  constructor(card: string, detail: string) {
    super(`${card}: ${detail}`);
    this.name = "MailUnreadableError";
  }
}

/** Reads the whole thread, or throws: a mail that cannot be read in full is not routine. */
export async function readWaitingMail(boxRoot: string, card: string): Promise<WaitingMail> {
  const schemas = await createCardSchemaMap(boxRoot);
  const refFrom = (fromPath: string, ref: string): string => {
    const resolved = resolveRefPath({ fromPath, ref, kind: "card" });
    if (resolved === null) throw new MailUnreadableError(card, `cannot follow ${ref}`);
    return resolved;
  };
  const read = async (relPath: string): Promise<string> => {
    const contained = resolveBoxRelativeRef(boxRoot, relPath);
    if (contained === null) throw new MailUnreadableError(card, `${relPath} is outside the box`);
    return readContainedFile(boxRoot, contained);
  };

  const thread = cardFields(parseCardText(await fs.readFile(path.join(boxRoot, card), "utf8"), { source: card, schemas, type: "email-thread" }), EmailThreadSchema);
  const messages: string[] = [];
  for (const { ref } of thread.messages) {
    const messageCard = refFrom(card, ref);
    const { email, attachments, "body-file": body } = cardFields(parseCardText(await read(messageCard), { source: messageCard, schemas, type: "email-message" }), EmailMessageSchema);
    // "Your statement is attached" says nothing of a payment that is overdue. The agent can open it.
    if (attachments !== undefined && attachments.length > 0) throw new MailUnreadableError(card, "it has an attachment, which the agent must open");
    messages.push([
      `From: ${email.from}`,
      `To: ${email.to ?? ""}`,
      `Received: ${email.received}`,
      `Subject: ${email.subject}`,
      "",
      await read(refFrom(messageCard, body.ref)),
    ].join("\n"));
  }
  const text = messages.join("\n\n----\n\n");
  if (messages.length === 0) throw new MailUnreadableError(card, "the thread has no message");
  if (text.length > MAIL_TEXT_LIMIT) throw new MailUnreadableError(card, `${String(text.length)} characters is too long to judge in one call`);
  return { card, subject: thread.email.subject, text };
}
