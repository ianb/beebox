/** Puts one judged mail in its landmark's folder: one move, one commit. */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { parseFrontmatterObject, renderFrontmatterBlock, splitCardContent } from "../../../../exports/cards.js";
import { writeFileAtomic } from "../../../../lib/atomic-write.js";
import { pathExistsStrict } from "../../../../lib/file-exists.js";
import { stageAndCommitPaths, unstageFiles } from "../../../../lib/git/core/operations.js";
import { withGmailTrackingLock } from "../../../../connectors/gmail/track.js";
import { attachDirFor } from "../../../../shared/attach-path.js";
import { createCollectorContext } from "../../../command-runner.js";
import { findOutsideReferrers, moveOne } from "../../../commands/move/operations/core.js";
import { landmarkScanRelDir } from "../../../landmark/root-dir.js";
import { readWaitingMail, type WaitingMail } from "../mail.js";
import type { MailVerdict } from "../judge.js";

/** Why a mail that was judged routine stays where it is. */
class MailPlaceTakenError extends Error {
  constructor(place: string) {
    super(`${place} is already there`);
    this.name = "MailPlaceTakenError";
  }
}

class MailChangedError extends Error {
  constructor() {
    super("the thread changed after it was judged");
    this.name = "MailChangedError";
  }
}

class MailLinkedError extends Error {
  constructor(referrers: string[]) {
    super(`${referrers.slice(0, 3).join(", ")}${referrers.length > 3 ? " and others" : ""} would have to change, because of a link to this mail`);
    this.name = "MailLinkedError";
  }
}

/** The thread card keeps this through later Gmail syncs (`preserveAgentFields`). */
function withContains(card: string, contains: string | null): string {
  const fields = parseFrontmatterObject(card);
  if (contains === null || fields === null || fields["contains"] !== undefined) return card;
  return renderFrontmatterBlock({ ...fields, contains }, splitCardContent(card).body);
}

interface Filing {
  mail: WaitingMail;
  verdict: Extract<MailVerdict, { kind: "file" }>;
}

/** Returns the mail's new path. Under the lock that keeps Gmail from writing the thread at its old one. */
export async function fileMail(boxRoot: string, filing: Filing): Promise<string> {
  return withGmailTrackingLock({ boxRoot, purpose: "routine-mail", action: () => fileUnderLock(boxRoot, filing) });
}

interface Written {
  /** The thread card's absolute path before and after the move. */
  sourcePath: string;
  destPath: string;
  /** The moved card before and after `contains` was added, the only text this step changes; null when it was not read yet. */
  written: { moved: string; described: string } | null;
  filesToStage: string[];
}

/** Takes back this step's own changes; an edit that somebody made since the move goes back with the mail. */
async function undoFiling(boxRoot: string, { sourcePath, destPath, written, filesToStage }: Written): Promise<void> {
  // A card that cannot be read or written back goes to the inbox as it is.
  try {
    if (written !== null) {
      const { moved, described } = written;
      const current = await fs.readFile(destPath, "utf8");
      if (current === described && described !== moved) await writeFileAtomic(destPath, { content: moved });
      if (current !== described && current !== moved) {
        console.warn(`[routine-mail] ${path.relative(boxRoot, destPath)} was edited while its commit was refused; the edit is kept`);
      }
    }
  } catch (error) {
    console.warn(`[routine-mail] ${path.relative(boxRoot, destPath)} cannot be read back; it goes to the inbox as it is:`, error);
  }
  try {
    // The mail first: a busy index can refuse the unstaging too.
    await moveOne({ ctx: createCollectorContext(boxRoot).ctx, sourcePath: destPath, destPath: sourcePath, leaveOthers: true });
  } catch (error) {
    // Nothing is overwritten to force the mail back. A person has to look.
    console.error(`[routine-mail] ${path.relative(boxRoot, destPath)} was not committed and could not go back to the inbox:`, error);
  }
  await unstageFiles(boxRoot, filesToStage);
}

/** When the commit is refused, the mail goes back where it was. */
async function fileUnderLock(boxRoot: string, { mail, verdict }: Filing): Promise<string> {
  if ((await readWaitingMail(boxRoot, mail.card)).text !== mail.text) throw new MailChangedError();
  const { destination, reason, contains, model } = verdict;
  const target = path.posix.join(landmarkScanRelDir(destination.dir), path.posix.basename(mail.card));
  const [sourcePath, destPath] = [path.join(boxRoot, mail.card), path.join(boxRoot, target)];
  for (const place of [destPath, attachDirFor(destPath)]) {
    if (await pathExistsStrict(place, { followLinks: false })) throw new MailPlaceTakenError(path.relative(boxRoot, place));
  }
  // The move would rewrite the link, and whoever has that document open could lose words.
  const referrers = await findOutsideReferrers(boxRoot, { sourcePath, destPath });
  if (referrers.length > 0) throw new MailLinkedError(referrers);
  const { ctx } = createCollectorContext(boxRoot);
  const { filesToStage } = await moveOne({ ctx, sourcePath, destPath, leaveOthers: true });
  let written: Written["written"] = null;
  try {
    const moved = await fs.readFile(destPath, "utf8");
    const described = withContains(moved, contains);
    written = { moved, described };
    if (described !== moved) await writeFileAtomic(destPath, { content: described });
    await stageAndCommitPaths(boxRoot, {
      paths: filesToStage,
      message: `File mail: ${mail.subject.replaceAll(/\s+/g, " ").slice(0, 80)} (${destination.name})\n\n${reason}`,
      trailers: { "Triggered-By": "bbx wakeup", Phase: "routine-mail", Destination: destination.ref, "Judged-By": model },
    });
  } catch (error) {
    await undoFiling(boxRoot, { sourcePath, destPath, written, filesToStage });
    throw error;
  }
  return target;
}
