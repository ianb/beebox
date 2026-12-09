#!/usr/bin/env tsx
/**
 * `dapple-rename-2026-12` runner (`plan.ts` holds the decision).
 *
 * 1. Plan: read every `*.figure.card` and every `.ts`/`.tsx`/`.mts`/`.cts`
 *    file under the box root. A figure card whose frontmatter does not parse
 *    exits 1 with nothing written, so `bbx engine migrate` records no
 *    manifest entry. Without `--apply` the runner stops here.
 * 2. Apply: write each changed file. Converted files plan as unchanged, so a
 *    rerun finishes a box left half-converted.
 * 3. Verify: re-plan; anything still to rewrite exits 1. `--verify` alone
 *    runs only this phase.
 *
 * `.git`, `node_modules`, `.beebox` and parked template mirrors are skipped.
 * Old-name mentions left in other files (prose) are counted, not changed.
 *
 * Usage:
 *   pnpm exec tsx src/scripts/migrate/dapple-rename/run.ts <boxRoot>           # plan only
 *   pnpm exec tsx src/scripts/migrate/dapple-rename/run.ts <boxRoot> --apply
 *   pnpm exec tsx src/scripts/migrate/dapple-rename/run.ts <boxRoot> --verify
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { TEMPLATE_UPDATES_DIR } from "../../../core/install-template-file.js";
import { planFigureCard, planSource } from "./plan.js";

export type RunMode = "plan" | "apply" | "verify";

const SKIP_DIRS = new Set([".git", "node_modules", ".beebox"]);
const SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const PREFIX = "dapple-rename:";

async function findFiles(boxRoot: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(rel: string): Promise<void> {
    const entries = await fs.readdir(path.join(boxRoot, rel), { withFileTypes: true });
    for (const entry of entries) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && child !== TEMPLATE_UPDATES_DIR) await walk(child);
      } else if (entry.isFile() && (entry.name.endsWith(".figure.card") || SOURCE.test(entry.name))) {
        found.push(child);
      }
    }
  }
  await walk("");
  return found.toSorted();
}

interface Plan {
  writes: { rel: string; after: string }[];
  refusals: string[];
}

async function planBox(boxRoot: string): Promise<Plan> {
  const plan: Plan = { writes: [], refusals: [] };
  for (const rel of await findFiles(boxRoot)) {
    const text = await fs.readFile(path.join(boxRoot, rel), "utf-8");
    if (rel.endsWith(".figure.card")) {
      const card = planFigureCard(text);
      if (card.kind === "refuse") plan.refusals.push(`${rel}: ${card.reason}`);
      if (card.kind === "rewrite") plan.writes.push({ rel, after: card.after });
    } else {
      const after = planSource(text);
      if (after !== null) plan.writes.push({ rel, after });
    }
  }
  return plan;
}

/** One run over one box. Returns the exit code and the lines it printed. */
export async function runDappleRename({ boxRoot, mode }: { boxRoot: string; mode: RunMode }): Promise<{ code: number; lines: string[] }> {
  const plan = await planBox(boxRoot);
  if (plan.refusals.length > 0) {
    return { code: 1, lines: [`${PREFIX} nothing written; cannot read:`, ...plan.refusals.map((r) => `  ${r}`)] };
  }
  if (mode === "verify") {
    if (plan.writes.length === 0) return { code: 0, lines: [`${PREFIX} verified: no old runtime or import left.`] };
    return { code: 1, lines: [`${PREFIX} still to rewrite:`, ...plan.writes.map((w) => `  ${w.rel}`)] };
  }
  if (plan.writes.length === 0) return { code: 0, lines: [`${PREFIX} already migrated.`] };
  if (mode === "plan") {
    return { code: 0, lines: [`${PREFIX} would rewrite ${String(plan.writes.length)} file(s) (dry run; pass --apply):`, ...plan.writes.map((w) => `  ${w.rel}`)] };
  }
  for (const write of plan.writes) await fs.writeFile(path.join(boxRoot, write.rel), write.after);
  const left = await planBox(boxRoot);
  if (left.writes.length > 0) {
    return { code: 1, lines: [`${PREFIX} verify failed; still to rewrite:`, ...left.writes.map((w) => `  ${w.rel}`)] };
  }
  return { code: 0, lines: [`${PREFIX} rewrote ${String(plan.writes.length)} file(s).`] };
}

// CLI entry — only when run directly, not when imported by a test.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const boxRoot = args.find((a) => !a.startsWith("--"));
  if (boxRoot === undefined) {
    console.error("Usage: dapple-rename/run.ts <boxRoot> [--apply | --verify]\n\nRename canvas-loop to dapple in figure cards and sketch imports.");
    process.exit(1);
  }
  const mode: RunMode = args.includes("--apply") ? "apply" : args.includes("--verify") ? "verify" : "plan";
  const { code, lines } = await runDappleRename({ boxRoot: path.resolve(boxRoot), mode });
  for (const line of lines) (code === 0 ? console.log : console.error)(line);
  process.exit(code);
}
