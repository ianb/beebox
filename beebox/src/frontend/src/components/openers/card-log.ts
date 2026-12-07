/**
 * A `{% button action="log" %}` press (plan:card-action-buttons, Track G):
 * it records an activity entry of kind `pressed` and sends no chat message.
 * The check means the box wrote the entry; the hover text shows what is
 * logged, the same structured data the agent and triggers read.
 */

import type { RecordOutcome } from "../../lib/activity/page-queue";
import type { PressState } from "./card-presses";
import { isRecord } from "@shared/is-record";

/** The words a log press's hover shows, from what it records: "Logs: event drink, ml 250", or the press alone. */
export function logPreview(activity: Record<string, unknown>): string {
  const data = isRecord(activity["data"]) ? activity["data"] : {};
  if (Object.keys(data).length === 0) return "Logs this press";
  const parts = Object.entries(data).map(([name, value]) => `${name} ${typeof value === "string" ? value : JSON.stringify(value)}`);
  return `Logs: ${parts.join(", ")}`;
}

/**
 * The press after the box answers. Written: sent. No answer: failed, which
 * stays pressable, since the write may or may not have landed and only the
 * person can judge a second press. Answered with nothing written, or no chat
 * to log into: forgotten, so the button is ready again.
 */
export function pressAfterLog(outcome: RecordOutcome | "no-chat"): PressState | undefined {
  if (outcome === "logged") return "sent";
  if (outcome === "uncertain") return "failed";
  return undefined;
}

/** The toast for an outcome the person should hear about, or null. */
export function logOutcomeNotice(outcome: RecordOutcome | "no-chat"): string | null {
  if (outcome === "not-logged") return "Not logged: the box did not record it";
  if (outcome === "no-chat") return "Not logged: this chat is not ready yet";
  return null;
}

/** The pressed-set words for a log button: the action and what it records, so an edit to its data is a new button. */
export function logPressText(activity: Record<string, unknown>): string {
  return `log\n${JSON.stringify(activity)}`;
}
