/**
 * Notices a step sent: the intent lines `BBX_NOTIFY_FAKE=1` appends to
 * `.beebox/notifications.jsonl` after the line count taken before the step.
 * Delivery lines (one per channel) are not notices.
 */

import { isRecord } from "../../../shared/is-record.js";

export interface Notice {
  title: string;
  body: string;
  loudness: string;
  source: string;
}

/** The number of lines in the log text; the mark a later diff starts from. */
export function lineCount(text: string): number {
  return text.split("\n").filter((line) => line.trim() !== "").length;
}

/** The intent lines after the first `from` non-empty lines. An unparsable line is skipped with a warning. */
export function noticesAfter(text: string, from: number): Notice[] {
  const lines = text.split("\n").filter((line) => line.trim() !== "").slice(from);
  const notices: Notice[] = [];
  for (const line of lines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (e) {
      console.warn(`build-eval: skipped an unparsable notification line (${String(e)}): ${line.slice(0, 120)}`);
      continue;
    }
    if (!isRecord(parsed) || parsed["kind"] !== "intent") continue;
    const field = (key: string): string => (typeof parsed[key] === "string" ? parsed[key] : "");
    notices.push({ title: field("title"), body: field("body"), loudness: field("loudness"), source: field("source") });
  }
  return notices;
}

/** What an expectation pattern is matched against. */
export function noticeText(notice: Notice): string {
  return `${notice.title}\n${notice.body}`;
}
