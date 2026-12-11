#!/usr/bin/env tsx
/**
 * `retire-browser-task-2026-12` runner: every `*.browser-task.card` becomes a
 * `*.doc.card` with the same stem (`plan.ts` holds the decision;
 * plan:web-data-sources, Track H). Phases:
 *
 * 1. Plan: read every card and `.md` file, call `planRetireBrowserTask`. A
 *    failure prints each path and exits 1 with nothing written, so the
 *    migration stays pending and later ones wait. Without `--apply` the runner
 *    stops here and prints the plan.
 * 2. Apply, in an order a rerun can resume from: docs, referrers, then the task
 *    cards' deletion. The stock drain procedure is removed last, with its
 *    `_config/template-versions.json` entry. Every write is atomic.
 * 3. Verify: no task card is left, and every doc written parses.
 *    `--verify` alone runs this phase and the next.
 * 4. Leftovers (exit 2, paths printed last, docs/cards/migrations.md "Leftover
 *    work exits 2"): a customized drain procedure (reported, never deleted), a
 *    parked update for it, box code or card frontmatter that still names task
 *    cards or the drain procedure. The sweep's agent repair works from them.
 *
 * Generated guidance (`.claude/`, `.agents/`), parked template mirrors, `.git`
 * and `node_modules` are skipped by the walk.
 *
 * Usage:
 *   pnpm exec tsx src/scripts/migrate/retire-browser-task/run.ts <boxRoot>           # plan only
 *   pnpm exec tsx src/scripts/migrate/retire-browser-task/run.ts <boxRoot> --apply
 *   pnpm exec tsx src/scripts/migrate/retire-browser-task/run.ts <boxRoot> --verify
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { TEMPLATE_UPDATES_DIR, readVersions, writeVersions } from "../../../core/install-template-file.js";
import { sha256Hex } from "../../../lib/content-hash.js";
import { writeFileAtomic } from "../../../lib/atomic-write.js";
import { parseCardText } from "../../../core/card-io.js";
import { splitCardContent } from "../../../cards/frontmatter.js";
import { createCardSchemaMap } from "../../../schemas.js";
import { SOFT_FAILURE_EXIT } from "../../../core/migration-run.js";
import { planRetireBrowserTask, type PlannedWrite } from "./plan.js";
import { DRAIN_PROCEDURE_PATH, STOCK_DRAIN_PROCEDURE_HASHES } from "./stock-procedure.js";

const SKIP_DIRS = new Set([".git", "node_modules", ".claude", ".agents"]);
const TEXT_SUFFIXES = [".card", ".md"];
const CODE_SUFFIXES = [".ts", ".tsx", ".js", ".mjs", ".json"];
const CODE_DIRS = ["src", "_config"];
const TASK_IN_CODE = /\.browser-task\.card|["']browser-task["']/;
const TASK_IN_FIELD = /\.browser-task\.card|browser-task-drain/;
const TASK_SUFFIX = ".browser-task.card";
const PREFIX = "retire-browser-task:";

/** Every file under `rel`, box-relative and sorted, with whether it is a regular file. */
async function walk(boxRoot: string, rel: string): Promise<Array<{ path: string; regular: boolean }>> {
  let entries;
  try {
    entries = await fs.readdir(path.join(boxRoot, rel), { withFileTypes: true });
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
  const out: Array<{ path: string; regular: boolean }> = [];
  for (const entry of entries) {
    const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && child !== TEMPLATE_UPDATES_DIR) out.push(...await walk(boxRoot, child));
    } else {
      out.push({ path: child, regular: entry.isFile() });
    }
  }
  return out.toSorted((a, b) => a.path.localeCompare(b.path));
}

async function readIfPresent(abs: string): Promise<string | null> {
  try {
    return await fs.readFile(abs, "utf8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

/** Remove the drain procedure when it is unedited stock. Returns true when it was removed. */
async function removeStockProcedure(boxRoot: string, stockHashes: readonly string[]): Promise<boolean> {
  const abs = path.join(boxRoot, DRAIN_PROCEDURE_PATH);
  const text = await readIfPresent(abs);
  if (text === null || !stockHashes.includes(sha256Hex(text))) return false;
  await fs.rm(abs);
  const versions = await readVersions(boxRoot);
  if (versions[DRAIN_PROCEDURE_PATH] !== undefined) {
    await writeVersions(boxRoot, Object.fromEntries(Object.entries(versions).filter(([key]) => key !== DRAIN_PROCEDURE_PATH)));
  }
  return true;
}

/** Work the repair agent has to do, one line per path. Printed last. */
async function leftovers(boxRoot: string): Promise<string[]> {
  const lines: string[] = [];
  const procedure = await readIfPresent(path.join(boxRoot, DRAIN_PROCEDURE_PATH));
  if (procedure !== null) {
    lines.push(`leftover: ${DRAIN_PROCEDURE_PATH} was edited, so it was kept; it drained browser-task cards, which are now doc cards: delete it or rewrite it`);
  }
  if ((await readIfPresent(path.join(boxRoot, TEMPLATE_UPDATES_DIR, DRAIN_PROCEDURE_PATH))) !== null) {
    lines.push(`leftover: ${TEMPLATE_UPDATES_DIR}/${DRAIN_PROCEDURE_PATH} is a parked update for a procedure that no longer ships; delete it`);
  }
  for (const dir of CODE_DIRS) {
    for (const file of await walk(boxRoot, dir)) {
      if (!file.regular || !CODE_SUFFIXES.some((suffix) => file.path.endsWith(suffix))) continue;
      if (TASK_IN_CODE.test(await fs.readFile(path.join(boxRoot, file.path), "utf8"))) {
        lines.push(`leftover: ${file.path} is box code that names browser-task cards; change it to doc cards`);
      }
    }
  }
  for (const file of await walk(boxRoot, "")) {
    if (!file.regular || !file.path.endsWith(".card") || file.path === DRAIN_PROCEDURE_PATH) continue;
    if (TASK_IN_FIELD.test(splitCardContent(await fs.readFile(path.join(boxRoot, file.path), "utf8")).frontmatterText)) {
      lines.push(`leftover: ${file.path} names browser-task cards or the drain procedure in a field; change it to doc cards`);
    }
  }
  return lines;
}

async function verify(boxRoot: string, written: PlannedWrite[]): Promise<string[]> {
  const problems = (await walk(boxRoot, "")).map((f) => f.path).filter((p) => p.endsWith(TASK_SUFFIX)).map((p) => `task card left: ${p}`);
  const schemas = await createCardSchemaMap(boxRoot);
  for (const write of written) {
    if (write.kind !== "doc") continue;
    const abs = path.join(boxRoot, write.path);
    try {
      parseCardText(await fs.readFile(abs, "utf8"), { source: abs, schemas });
    } catch (e) {
      problems.push(`does not parse: ${write.path}: ${errorMessage(e)}`);
    }
  }
  return problems;
}

export type RunMode = "plan" | "apply" | "verify";

/** One run over one box. Returns the exit code and the lines it printed. */
export async function runRetireBrowserTask(
  options: { boxRoot: string; mode: RunMode; stockHashes?: readonly string[] },
): Promise<{ code: number; lines: string[] }> {
  const { boxRoot, mode } = options;
  const stockHashes = options.stockHashes ?? STOCK_DRAIN_PROCEDURE_HASHES;
  const lines: string[] = [];
  let written: PlannedWrite[] = [];
  if (mode !== "verify") {
    const texts = new Map<string, string>();
    for (const file of await walk(boxRoot, "")) {
      if (file.regular && TEXT_SUFFIXES.some((suffix) => file.path.endsWith(suffix))) texts.set(file.path, await fs.readFile(path.join(boxRoot, file.path), "utf8"));
    }
    const plan = planRetireBrowserTask({ texts });
    if (plan.failures.length > 0) {
      for (const failure of plan.failures) lines.push(`failed: ${failure}`);
      lines.push(`${PREFIX} ${String(plan.failures.length)} failure(s); nothing written.`);
      return { code: 1, lines };
    }
    const dry = mode === "plan" ? " (dry run; pass --apply)" : "";
    for (const write of plan.writes) lines.push(`${write.kind} ${write.path}${dry}`);
    for (const card of plan.deletes) lines.push(`delete ${card}${dry}`);
    lines.push(`${PREFIX} task cards ${String(plan.deletes.length)}, referrers ${String(plan.writes.filter((w) => w.kind === "referrer").length)}.`);
    if (mode === "plan") return { code: 0, lines };
    for (const kind of ["doc", "referrer"] as const) {
      for (const w of plan.writes.filter((x) => x.kind === kind)) {
        const abs = path.join(boxRoot, w.path);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await writeFileAtomic(abs, { content: w.after });
      }
    }
    for (const card of plan.deletes) await fs.rm(path.join(boxRoot, card));
    if (await removeStockProcedure(boxRoot, stockHashes)) lines.push(`delete ${DRAIN_PROCEDURE_PATH}`);
    written = plan.writes;
  }
  const problems = await verify(boxRoot, written);
  if (problems.length > 0) {
    lines.push(...problems, `${PREFIX} verify failed; ${String(problems.length)} problem(s).`);
    return { code: 1, lines };
  }
  const left = await leftovers(boxRoot);
  if (left.length > 0) {
    lines.push(...left, `${PREFIX} converted; ${String(left.length)} leftover(s) need a decision.`);
    return { code: SOFT_FAILURE_EXIT, lines };
  }
  if (mode === "verify") lines.push(`${PREFIX} verify clean.`);
  return { code: 0, lines };
}

// CLI entry — only when run directly, not when imported by a test.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const boxRoot = args.find((a) => !a.startsWith("--"));
  if (boxRoot === undefined) {
    console.error("Usage: retire-browser-task/run.ts <boxRoot> [--apply | --verify]\n\nConvert every browser-task card into a doc card.");
    process.exit(1);
  }
  const mode: RunMode = args.includes("--verify") ? "verify" : args.includes("--apply") ? "apply" : "plan";
  const { code, lines } = await runRetireBrowserTask({ boxRoot: path.resolve(boxRoot), mode });
  for (const line of lines) (code === 0 ? console.log : console.error)(line);
  process.exit(code);
}
