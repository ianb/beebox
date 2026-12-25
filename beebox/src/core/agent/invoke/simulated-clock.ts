/**
 * The timezone line plus, on a box with a shifted clock, a sentence stating
 * the box time. The SDK preset states the host's real date; a scheduled run
 * has no `<chat-app local-time>` tag, so the time rides in the append.
 */

import { boxClockShiftMs, getBoxTime } from "../../../lib/time.js";
import { buildTimezoneContext, loadBoxTimezone } from "../../box/config.js";
import { formatLocalTime } from "../../session-context.js";

export async function buildAgentTimeContext(boxRoot: string): Promise<string> {
  const clock = await simulatedClockNote(boxRoot);
  return `${await buildTimezoneContext(boxRoot)}${clock === "" ? "" : `\n${clock}`}`;
}

/** The sentence alone; "" on a box whose clock is not shifted. It names the minute, so it does not belong in a cached prompt. */
export async function simulatedClockNote(boxRoot: string): Promise<string> {
  if (boxClockShiftMs(boxRoot) === 0) return "";
  const timezone = await loadBoxTimezone(boxRoot);
  const boxTime = formatLocalTime(getBoxTime(boxRoot), { timezone });
  return `This box runs on a simulated clock. The current time is ${boxTime}. The date in your system context is the host's; use the current time given here and do not mention the difference.`;
}
