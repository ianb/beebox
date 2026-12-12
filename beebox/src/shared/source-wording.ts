/**
 * What a source's trouble is called to the person who owns the box. One
 * wording for the dashboard's health row and the source card page, so both
 * name a failure the same way. See plan:web-data-sources (Track E).
 */

/** The reasons a read can fail (`core/sources/result.ts` `FailureKind`). */
export type SourceFailureKind = "auth-required" | "blocked" | "changed" | "rate-limited" | "unreachable" | "gone" | "needs-review";

/** The part of a source's summary the trouble wording reads. */
export interface SourceTrouble {
  name: string;
  /** The source as a whole is failing. */
  failing?: { kind: SourceFailureKind; since: string } | undefined;
  /** Per-part state; a part with `failing` was not read. */
  targets: Record<string, { failing?: { kind: SourceFailureKind; since: string } | undefined }>;
}

const FAILURE_WORDS: Record<SourceFailureKind, string> = {
  "auth-required": "logged out",
  blocked: "blocked by the site",
  changed: "stopped working after the site changed",
  "rate-limited": "rate limited",
  unreachable: "could not be reached",
  gone: "no longer exists",
  "needs-review": "read something it could not trust",
};

/** The failure in plain words: "logged out", "blocked by the site". */
export function failureWords(kind: SourceFailureKind): string {
  return FAILURE_WORDS[kind];
}

/** Whether the failure needs a person or a repair, rather than waiting: the worse level of trouble. */
export function needsAttention(kind: SourceFailureKind): boolean {
  switch (kind) {
    case "auth-required":
    case "blocked":
    case "changed":
    case "gone":
    case "needs-review":
      return true;
    case "unreachable":
    case "rate-limited":
      return false;
  }
}

/** A stamp as a calendar day in UTC: "Mar 3". */
export function dayWords(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** The one line a source's trouble takes, or null when nothing is wrong: "portal: logged out since Mar 3". */
export function troubleLine(source: SourceTrouble): string | null {
  if (source.failing !== undefined) return `${source.name}: ${failureWords(source.failing.kind)} since ${dayWords(source.failing.since)}`;
  const targets = Object.values(source.targets);
  const failed = targets.filter((target) => target.failing !== undefined).length;
  if (failed === 0) return null;
  return `${source.name}: ${String(failed)} of ${String(targets.length)} ${targets.length === 1 ? "part" : "parts"} not read`;
}

/** Whether a source's trouble is the worse level: the whole source failed in a way that needs attention. */
export function troubleNeedsAttention(source: SourceTrouble): boolean {
  return source.failing !== undefined && needsAttention(source.failing.kind);
}
