#!/usr/bin/env tsx
/**
 * `annex-config-2026-11`: converge the box's git-annex configuration on the
 * widened `ASSET_EXTENSIONS` (`.bin`, office and archive types) and restage
 * files that were staged as raw bytes before their extension was an asset.
 * Plan: plan:attach-guard-bin-text, Track 3.
 *
 * 1. Run the `bbx doctor annex` repair pass. Only the checks this migration
 *    owns fail it; another failed check (missing content, an unflushed
 *    journal) is printed and left to `bbx doctor annex`, because migrations run
 *    in order and an unrelated fault here would hold back every later one.
 * 2. Refuse a local `annex.largefiles` in git config: it overrides the
 *    git-annex branch value the doctor repairs.
 * 3. Restage raw asset blobs (`core/annex/restage-raw-assets.ts`).
 * 4. Verify: no staged asset blob is still raw.
 *
 * Writes no tracked file. A box already current reports "already current".
 *
 * Usage:
 *   pnpm exec tsx src/scripts/migrate/annex-config/run.ts <boxRoot>           # check only
 *   pnpm exec tsx src/scripts/migrate/annex-config/run.ts <boxRoot> --apply
 */

import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { runAnnexDoctor } from "../../../core/annex/doctor/core.js";
import { restageRawAssets } from "../../../core/annex/restage-raw-assets.js";
import { findStagedUnlistedBinaries } from "../../../core/annex/staged-unlisted.js";
import { getBoxShape } from "../../../lib/box-shape.js";
import { createGitAnnexService } from "../../../services/git-annex.js";
import { errorMessage } from "../../../shared/error-guards.js";

export type RunMode = "plan" | "apply";

/** Doctor checks whose failure means this migration did not converge. */
const OWNED_CHECKS = new Set(["binary", "initialized", "largefiles", "annexed-coverage", "attributes"]);

/** One run over one box. Returns the exit code and the lines it printed. */
export async function runAnnexConfig({ boxRoot, mode }: { boxRoot: string; mode: RunMode }): Promise<{ code: number; lines: string[] }> {
  await getBoxShape(boxRoot);
  const annex = createGitAnnexService();
  const lines: string[] = [];
  const doctor = await runAnnexDoctor(annex, { repoRoot: boxRoot, boxRoot, options: { check: mode === "plan" } });
  let failed = false;
  for (const check of doctor.checks) {
    if (check.status === "repaired") lines.push(`annex-config: repaired ${check.id}: ${check.message}`);
    if (check.status !== "failed") continue;
    if (OWNED_CHECKS.has(check.id)) {
      failed = true;
      lines.push(`annex-config: ${check.id}: ${check.message}`);
    } else {
      lines.push(`annex-config: not part of this migration, see \`bbx doctor annex\`: ${check.id}: ${check.message}`);
    }
  }
  const local = await annex.getGitConfig(boxRoot, "annex.largefiles");
  if (local !== null) {
    failed = true;
    lines.push(`annex-config: git config sets annex.largefiles (${local}), which overrides the box's asset rule. Remove it: git config --unset annex.largefiles`);
  }
  // A dry run reports the doctor's findings as what --apply would repair.
  if (failed && mode === "apply") return { code: 1, lines };

  const raw = (await findStagedUnlistedBinaries(boxRoot)).filter((f) => f.allowlisted);
  if (mode === "plan") {
    for (const f of raw) lines.push(`would restage ${f.relPath} as an annex pointer (dry run; pass --apply)`);
    if (raw.length === 0 && lines.length === 0) lines.push("annex-config: already current.");
    return { code: 0, lines };
  }

  for (const outcome of await restageRawAssets(boxRoot)) {
    switch (outcome.status) {
      case "restaged":
        lines.push(`annex-config: restaged ${outcome.relPath} as an annex pointer`);
        break;
      case "working-file-differs":
        lines.push(`annex-config: ${outcome.relPath}: the file on disk differs from its staged bytes; left both as they are. Stage the version to keep, then rerun.`);
        break;
      case "working-file-missing":
        lines.push(`annex-config: ${outcome.relPath}: staged but missing on disk; left staged. Restore or unstage it, then rerun.`);
        break;
      case "not-annexed":
        lines.push(`annex-config: ${outcome.relPath}: ${outcome.detail}`);
        break;
    }
  }
  const remaining = (await findStagedUnlistedBinaries(boxRoot)).filter((f) => f.allowlisted);
  if (remaining.length > 0) {
    lines.push(`annex-config: verify failed: ${String(remaining.length)} staged asset file(s) still hold raw bytes.`);
    return { code: 1, lines };
  }
  if (lines.length === 0) lines.push("annex-config: already current.");
  return { code: 0, lines };
}

// CLI entry — only when run directly, not when imported by a test.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const boxRoot = args.find((a) => !a.startsWith("--"));
  if (boxRoot === undefined) {
    console.error("Usage: annex-config/run.ts <boxRoot> [--apply]\n\nConverge git-annex configuration and restage raw asset blobs.");
    process.exit(1);
  }
  const mode: RunMode = args.includes("--apply") ? "apply" : "plan";
  try {
    const { code, lines } = await runAnnexConfig({ boxRoot: path.resolve(boxRoot), mode });
    for (const line of lines) (code === 0 ? console.log : console.error)(line);
    process.exit(code);
  } catch (e) {
    console.error(`annex-config: failed: ${errorMessage(e)}`);
    process.exit(1);
  }
}
