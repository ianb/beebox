/** Whether a record's own date has passed: it left because it is over, not because it was removed. */

import { isRecord } from "../../../shared/is-record.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** True when the record's `ends` field is a time before `now`. A bare date ends when its day does. */
export function hasEnded(data: unknown, { ends, now }: { ends: string | undefined; now: string }): boolean {
  if (ends === undefined || !isRecord(data)) return false;
  const value = data[ends];
  if (typeof value !== "string") return false;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return false;
  const end = DATE_ONLY.test(value) ? parsed + DAY_MS : parsed;
  return end < Date.parse(now);
}
