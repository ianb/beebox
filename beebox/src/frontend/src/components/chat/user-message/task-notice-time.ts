/**
 * The time a background-task pill shows, when the notice is late.
 *
 * The CLI writes a task notice into the transcript with the next turn, which
 * can come hours after the task stopped and after a restart
 * (`TaskNoticeTimes` in `cli/lib/session-entry.ts`). The pill sits where it was delivered, so
 * without a time it reads as if the task had just stopped. When the notice was
 * queued more than a minute before it was delivered, the pill names the queue
 * time, in the viewer's own timezone (the browser's, as every chat time is):
 * the time alone on the day it was delivered, the date too otherwise.
 */

import { friendlyDate } from "../../ui/FriendlyDate";

const LATE_MS = 60_000;

export function lateNoticeTime({ queuedAt, deliveredAt }: { queuedAt: string | undefined; deliveredAt: string | undefined }): string | null {
  if (queuedAt === undefined || deliveredAt === undefined) return null;
  const queued = Date.parse(queuedAt);
  const delivered = Date.parse(deliveredAt);
  if (Number.isNaN(queued) || Number.isNaN(delivered) || delivered - queued <= LATE_MS) return null;
  const sameDay = new Date(queued).toDateString() === new Date(delivered).toDateString();
  return friendlyDate(queued, sameDay ? "time" : undefined);
}
