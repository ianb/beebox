/**
 * `sources`: web data sources that are failing (plan:web-data-sources,
 * Track E). Only an active source counts; a stopped, finished or gone source
 * is never a health problem. A whole-source failure that needs a person or a
 * repair (logged out, blocked, changed, no longer exists) is an error; a
 * passing outage, a rate limit or one unread part is a warning.
 */

import { listSourceNames, summarizeSource } from "../../../../../core/sources/summary.js";
import type { HealthCheck } from "../../../../../shared/health-check.js";
import { troubleLine, troubleNeedsAttention, type SourceTrouble } from "../../../../../shared/source-wording.js";

/** A source's state for the check; `status` is the card's. */
export interface SourceHealthInput extends SourceTrouble {
  status: string;
}

/** The row for a set of sources. Pure: the sources are already read. */
export function sourcesCheckFor(sources: SourceHealthInput[], unreadable: string[]): HealthCheck {
  const active = sources.filter((source) => source.status === "active");
  const troubled = active.flatMap((source) => {
    const line = troubleLine(source);
    return line === null ? [] : [{ line, severe: troubleNeedsAttention(source) }];
  });
  const lines = [...troubled.map((t) => t.line), ...unreadable];
  if (lines.length === 0) {
    const message = sources.length === 0 && unreadable.length === 0 ? "No web sources" : "No web source needs attention";
    return { name: "sources", ok: true, message, severity: "warning" };
  }
  return {
    name: "sources",
    ok: false,
    message: lines.join("; "),
    severity: troubled.some((t) => t.severe) ? "error" : "warning",
  };
}

/** The `sources` row for a box. */
export async function sourcesCheck(boxRoot: string): Promise<HealthCheck> {
  const sources: SourceHealthInput[] = [];
  const unreadable: string[] = [];
  for (const name of await listSourceNames(boxRoot)) {
    try {
      sources.push(await summarizeSource(boxRoot, name));
    } catch (e) {
      unreadable.push(`${name}: could not be read (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return sourcesCheckFor(sources, unreadable);
}
