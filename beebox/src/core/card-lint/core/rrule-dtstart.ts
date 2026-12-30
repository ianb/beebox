/**
 * A scheduled script's `rrule` should say when it starts. Without a DTSTART the
 * scheduler counts from midnight UTC of the last run's day
 * (`parseScheduleRrule`), which is rarely the time a person meant, and COUNT or
 * an INTERVAL phase have nothing fixed to count from. The schedule still runs;
 * this is a warning so the agent writing the card adds the start.
 *
 * Without a `timezone` on the card an rrule is evaluated in UTC. When the box has
 * a timezone, the message suggests it, so the boxholder's "9am" stays 9am. A card
 * that has a `timezone` must have a start; the schema says so.
 */

import type { LintIssue } from "../../../cards/lint-format.js";
import { loadBoxTimezone } from "../../box/config.js";

export async function rruleDtstartWarnings({ fields, boxRoot }: { fields: Record<string, unknown>; boxRoot: string }): Promise<LintIssue[]> {
  const rrule = fields["rrule"];
  if (typeof rrule !== "string" || /\bDTSTART\b/iu.test(rrule) || fields["timezone"] !== undefined) return [];
  const timezone = await loadBoxTimezone(boxRoot);
  // A one-line rule takes it inline; a multi-line one (RRULE: plus EXDATE:)
  // takes its own first line, since rrulestr reads `;DTSTART=` only on the rule.
  const start = timezone === null ? "<yyyymmdd>T<hhmmss>Z" : "<yyyymmdd>T<hhmmss>";
  const fixed = rrule.trim().includes("\n") ? `a first line \`DTSTART:${start}\`` : `\`${rrule.trim()};DTSTART=${start}\``;
  const how = timezone === null ? `Add the start in UTC: ${fixed}` : `Add \`timezone: ${timezone}\` and the start in that zone: ${fixed}`;
  return [{
    type: "validation",
    severity: "warning",
    message: `rrule has no DTSTART, so it runs at midnight UTC on matching days. ${how}`,
  }];
}
