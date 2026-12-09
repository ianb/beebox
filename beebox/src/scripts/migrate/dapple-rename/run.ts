#!/usr/bin/env tsx
/**
 * `dapple-rename-2026-12` runner (`plan.ts` holds the decision).
 *
 * 1. Plan: read every `*.figure.card`, every script the box compiler loads
 *    (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts`, `.cts`) and every
 *    `.css` file under the box root. Without `--apply` the runner stops here.
 * 2. Apply: write each changed file. Converted files plan as unchanged, so a
 *    rerun finishes a box left half-converted.
 * 3. Verify: re-plan; anything still to rewrite exits 1. `--verify` alone
 *    runs only this phase.
 *
 * Leftover work exits 2 with its paths (docs/cards/migrations.md, "Leftover
 * work exits 2"), after the other files are converted: a figure card whose
 * frontmatter does not parse, and box code or CSS still using a figure style
 * hook by its old `cl-` name.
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
import { planFigureCard, planSource, usesOldHook } from "./plan.js";

export type RunMode = "plan" | "apply" | "verify";

const SKIP_DIRS = new Set([".git", "node_modules", ".beebox"]);
const SOURCE = /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
const STYLE = /\.css$/;
const PREFIX = "dapple-rename:";

async function findFiles(boxRoot: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(rel: string): Promise<void> {
    const entries = await fs.readdir(path.join(boxRoot, rel), { withFileTypes: true });
    for (const entry of entries) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && child !== TEMPLATE_UPDATES_DIR) await walk(child);
      } else if (entry.isFile() && (entry.name.endsWith(".figure.card") || SOURCE.test(entry.name) || STYLE.test(entry.name))) {
        found.push(child);
      }
    }
  }
  await walk("");
  return found.toSorted();
}

interface Plan {
  writes: { rel: string; after: string }[];
  /** Leftover work for the repair agent, one line per path. */
  leftovers: string[];
}

async function planBox(boxRoot: string): Promise<Plan> {
  const plan: Plan = { writes: [], leftovers: [] };
  for (const rel of await findFiles(boxRoot)) {
    const text = await fs.readFile(path.join(boxRoot, rel), "utf-8");
    if (rel.endsWith(".figure.card")) {
      const card = planFigureCard(text);
      if (card.kind === "refuse") plan.leftovers.push(`${rel}: ${card.reason}; set its runtime to dapple if it was canvas-loop`);
      if (card.kind === "rewrite") plan.writes.push({ rel, after: card.after });
      continue;
    }
    const after = SOURCE.test(rel) ? planSource(text) : null;
    if (after !== null) plan.writes.push({ rel, after });
    if (usesOldHook(after ?? text)) plan.leftovers.push(`${rel}: uses a figure style hook by its old cl- name; rename it dapple- (--cl-card-paper becomes --dapple-card-paper, .cl-figure becomes .dapple-figure)`);
  }
  return plan;
}

/** Exit 2 with each leftover path, or 0 with the summary. */
function withLeftovers(leftovers: string[], summary: string): { code: number; lines: string[] } {
  if (leftovers.length === 0) return { code: 0, lines: [summary] };
  return { code: 2, lines: [summary, `${PREFIX} left for repair:`, ...leftovers.map((l) => `  ${l}`)] };
}

/** One run over one box. Returns the exit code and the lines it printed. */
export async function runDappleRename({ boxRoot, mode }: { boxRoot: string; mode: RunMode }): Promise<{ code: number; lines: string[] }> {
  const plan = await planBox(boxRoot);
  if (mode === "verify") {
    if (plan.writes.length > 0) return { code: 1, lines: [`${PREFIX} still to rewrite:`, ...plan.writes.map((w) => `  ${w.rel}`)] };
    return withLeftovers(plan.leftovers, `${PREFIX} verified: no old runtime or import left.`);
  }
  if (mode === "plan") {
    const head = plan.writes.length === 0 ? `${PREFIX} nothing to rewrite.` : `${PREFIX} would rewrite ${String(plan.writes.length)} file(s) (dry run; pass --apply):`;
    return { code: 0, lines: [head, ...plan.writes.map((w) => `  ${w.rel}`), ...plan.leftovers.map((l) => `  left: ${l}`)] };
  }
  for (const write of plan.writes) await fs.writeFile(path.join(boxRoot, write.rel), write.after);
  const left = await planBox(boxRoot);
  if (left.writes.length > 0) {
    return { code: 1, lines: [`${PREFIX} verify failed; still to rewrite:`, ...left.writes.map((w) => `  ${w.rel}`)] };
  }
  return withLeftovers(left.leftovers, plan.writes.length === 0 ? `${PREFIX} already migrated.` : `${PREFIX} rewrote ${String(plan.writes.length)} file(s).`);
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
