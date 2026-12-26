/**
 * `bbx validate --pre-commit`: everything the per-box pre-commit hook needs, in
 * ONE process.
 *
 * The hook used to invoke `bbx` three times (staged validation, box-wide link
 * scan, unlisted-binary walk). Each invocation paid the full CLI startup floor
 * (~0.7s) for ~0.05–0.15s of actual work, and commit duration is also git-lock
 * hold duration for a box, so the boots dominated every commit. See
 * `plan:commit-performance`.
 *
 * The three checks keep their individual semantics, with one deliberate change
 * each to the box-wide passes:
 *
 * - **Link scan** runs only when the staged diff deletes or renames a path.
 *   Only a delete/rename can make a link in an *unstaged* referrer newly
 *   dangle; an added or modified file can break only its own links, which the
 *   staged pass already checks. Side effect, accepted: a pre-existing dangling
 *   link stops being re-warned on every unrelated commit — `bbx health` and
 *   `bbx validate --links` still surface it on demand.
 * - **References to moved files** are fixed first, so the checks see the result
 *   (`core/renamed-refs.ts`). Only a commit that renames a file pays for it.
 * - **Unlisted binaries** are read from the index rather than the tree
 *   (`core/annex/staged-unlisted.ts`).
 */
import { typeFromFilename } from "../../../core/card-io.js";
import { isSystemCardType } from "../../../shared/system-card-paths.js";
import { checkStagedSystemCards } from "../../../core/system-cards.js";


import { formatLintResults } from "../../../exports/cards.js";
import { lintCardsDispatch } from "../../../core/card-lint/core/lint-cards.js";
import { buildLoadContext } from "../../../core/load-context.js";
import { loadValidationIgnore } from "../../../core/validation-ignore.js";
import {
  describeStagedUnlistedBinaries,
  findStagedUnlistedBinaries,
} from "../../../core/annex/staged-unlisted.js";
import { listStagedCards, listStagedRelPaths } from "../../../lib/staged-files.js";
import { getBoxShape, findLegacySchemaFiles, describeLegacySchemaFiles } from "../../../lib/box-shape.js";
import { checkBoxRoot } from "../../../lib/box-root-check.js";
import { checkReservedSegmentErrors } from "./box-checks.js";
import { describeRenamedRefs, repairRenamedRefs } from "../../../core/renamed-refs.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { checkStagedTrickHelp } from "./trick-help.js";
import { checkStagedViewMarkdown } from "./view-markdown.js";
import {
  boxWideLinkWarnings,
  formatMarkdownResults,
  listStagedMarkdown,
  lintMarkdownFiles,
} from "../../validate-markdown.js";

export interface PreCommitOutcome {
  /** Blocking findings, formatted for stdout. Empty when everything passed. */
  report: string;
  /**
   * Warn-only box-wide link findings for stderr; null when the scan was skipped
   * (no staged delete/rename) or found nothing. Never affects the exit code.
   */
  linkWarnings: string | null;
  /** What was fixed because this commit moves files, for stderr; null when nothing was. */
  movedRefs: string | null;
  /** Blocking errors. Non-zero means the commit must be rejected. */
  errorCount: number;
}

/** A failed repair must not cost the commit: the link scan still reports what is broken. */
async function fixMovedRefs(boxRoot: string): Promise<string | null> {
  try {
    const report = await repairRenamedRefs(boxRoot);
    return report === null ? null : describeRenamedRefs(report);
  } catch (error) {
    return `Could not update references to the files this commit moves: ${errorMessage(error)}`;
  }
}

/**
 * Run the three commit-time checks against `boxRoot`. Silent when clean: the
 * hook runs on every commit, so "No staged cards or markdown to validate" would
 * be noise on every single one.
 */
export async function runPreCommitChecks(boxRoot: string): Promise<PreCommitOutcome> {
  const movedRefs = await fixMovedRefs(boxRoot);
  // The reads below are independent, and most are git processes; started
  // together they overlap instead of queueing (the hook runs on every commit).
  const [ignore, stagedCards, stagedMarkdown, systemCardErrors, unlisted, shape, strays, reservedSegmentErrors, removals, trickHelpErrors, viewErrors] = await Promise.all([
    loadValidationIgnore(boxRoot),
    listStagedCards(boxRoot),
    listStagedMarkdown(boxRoot),
    checkStagedSystemCards(boxRoot),
    findStagedUnlistedBinaries(boxRoot),
    getBoxShape(boxRoot),
    checkBoxRoot(boxRoot),
    checkReservedSegmentErrors(boxRoot),
    listStagedRelPaths(boxRoot, { diffFilter: "DR" }),
    checkStagedTrickHelp(boxRoot),
    checkStagedViewMarkdown(boxRoot),
  ]);
  const cards = stagedCards.filter((p) => !ignore.isIgnored(p) && !isSystemCardType(typeFromFilename(p) ?? ""));
  const mdFiles = stagedMarkdown.filter((p) => !ignore.isIgnored(p));

  const sections: string[] = [];
  let errorCount = systemCardErrors.length;
  if (systemCardErrors.length > 0) sections.push(systemCardErrors.join("\n"));

  if (cards.length > 0) {
    // Built only when there are staged cards — loading every schema is the
    // expensive half of the staged pass, and most commits have none.
    const ctx = await buildLoadContext(boxRoot);
    const summary = await lintCardsDispatch(cards, { boxRoot, ctx });
    errorCount += summary.totalErrors;
    // Only when there is something to say: `formatLintResults` otherwise emits
    // a "✓ N files checked" line, which on the commit path is one more line of
    // routine-success output on every single commit.
    if (summary.totalErrors > 0 || summary.totalWarnings > 0) {
      const output = formatLintResults(summary);
      if (output) sections.push(output);
    }
  }

  if (mdFiles.length > 0) {
    const summary = await lintMarkdownFiles(mdFiles, { boxRoot });
    errorCount += summary.totalErrors;
    const output = formatMarkdownResults(summary);
    if (output) sections.push(output);
  }

  if (unlisted.length > 0) {
    errorCount += unlisted.length;
    sections.push(describeStagedUnlistedBinaries(unlisted));
  }

  // Misplaced legacy `_config/schemas/*.ts` blocks here just as it does in every
  // other validate scope (see `checkLegacySchemaPath` in `validate.ts`) — the
  // hook is the surface most likely to catch it before anything else loads the
  // box. One readdir; negligible on the commit path.
  const legacySchemaFiles = await findLegacySchemaFiles(shape);
  if (legacySchemaFiles.length > 0) {
    errorCount += legacySchemaFiles.length;
    sections.push(describeLegacySchemaFiles(shape, legacySchemaFiles));
  }

  // The closed-vocabulary root check (Track C): a stray root entry (the
  // recreated-two-root shape the test1 incident documents) blocks the
  // commit here, not just warns in `bbx status` — this is the check meant
  // to catch it AT commit time. One readdir; negligible on the commit path.
  if (strays.length > 0) {
    errorCount += strays.length;
    sections.push(strays.map((s) => `Box root: ${s.message}`).join("\n"));
  }

  // Below-root reserved area names block the commit too — the pre-commit
  // walk is the declared net for out-of-band writes (a plain `mkdir` from an
  // agent shell) that the CLI/HTTP guards never saw.
  if (reservedSegmentErrors.length > 0) {
    errorCount += reservedSegmentErrors.length;
    sections.push(reservedSegmentErrors.join("\n"));
  }

  // A new or edited trick must declare its help text; an untouched one does
  // not block an unrelated commit.
  if (trickHelpErrors.length > 0) {
    errorCount += trickHelpErrors.length;
    sections.push(trickHelpErrors.join("\n"));
  }

  // The same scope: a new or edited view must render card text with `Markdown`.
  if (viewErrors.length > 0) {
    errorCount += viewErrors.length;
    sections.push(viewErrors.join("\n"));
  }

  const linkWarnings = removals.length > 0 ? await boxWideLinkWarnings(boxRoot) : null;

  return { report: sections.join("\n\n"), linkWarnings, movedRefs, errorCount };
}

/**
 * Reject `--pre-commit` paired with another scope. Same posture as
 * `rejectUnsupportedCanonicalScope`: half-working would read as "this commit is
 * clean", so an unsupported combination errors out instead.
 */
export function rejectUnsupportedPreCommitScope(input: {
  preCommit: boolean;
  options: { staged?: boolean; hook?: boolean; links?: boolean; urls?: boolean; urlsSince?: string; canonical?: boolean; all?: boolean };
  targetPaths: string[];
}): void {
  const { preCommit, options, targetPaths } = input;
  if (!preCommit) return;
  const conflicts: string[] = [];
  if (options.staged === true) conflicts.push("--staged");
  if (options.all === true) conflicts.push("--all");
  if (options.hook === true) conflicts.push("--hook");
  if (options.links === true) conflicts.push("--links");
  if (options.canonical === true) conflicts.push("--canonical");
  if (options.urls === true || typeof options.urlsSince === "string") conflicts.push("--urls");
  if (targetPaths.length > 0) conflicts.push("explicit paths");
  if (conflicts.length === 0) return;
  console.error(
    `Error: --pre-commit is the whole commit-time suite and does not combine with ${conflicts.join(", ")}. ` +
    "Run `bbx validate --pre-commit` on its own."
  );
  process.exit(1);
}
