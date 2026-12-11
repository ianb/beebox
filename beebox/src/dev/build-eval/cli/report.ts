/** The plain-text report of build eval runs: one table per run, and a summary across runs. */

import type { RunResult } from "./run.js";

function buildLine(result: RunResult): string {
  const { build } = result;
  if (build === null) return `check only, against ${result.built}`;
  const turns = build.turns === null ? "" : ` in ${build.turns}${build.maxTurns === null ? "" : ` of ${build.maxTurns}`} turns`;
  const reads = build.engineReads.length === 0 ? "none" : build.engineReads.join(", ");
  return `build ${build.outcome}${turns}; ${build.requests} request(s) to the site while building; engine files read: ${reads}`;
}

/** One run as a table: the build, what it added, and each step. */
export function formatRun(result: RunResult): string {
  const lines = [`${result.scenario} run ${result.run}: ${result.pass ? "PASS" : "FAIL"}`, `  ${buildLine(result)}`];
  const cards = result.schedules.map((card) => `${card.name} (${card.group}${card.oneTime ? ", once" : ""})`).join(", ");
  lines.push(`  sources: ${result.sources.join(", ") || "none"}; schedule cards: ${cards || "none"}`);
  if (result.leftBuilding.length > 0) lines.push(`  sources left building (never started; their watches only print): ${result.leftBuilding.join(", ")}`);
  const width = Math.max(...result.steps.map((step) => step.label.length), 4);
  for (const step of result.steps) {
    lines.push(`  ${step.pass ? "pass" : "FAIL"}  ${step.label.padEnd(width)}  ${step.evidence}`);
  }
  if (result.kept) lines.push(`  kept: ${result.built} (built), ${result.checked} (after the steps)`);
  return lines.join("\n");
}

/** Passes per step across runs, and each run's build outcome. */
export function formatSummary(results: RunResult[]): string {
  const labels: string[] = [];
  for (const result of results) {
    for (const step of result.steps) if (!labels.includes(step.label)) labels.push(step.label);
  }
  const width = Math.max(...labels.map((label) => label.length), 4);
  const lines = [`Summary over ${results.length} run(s):`];
  const outcomes = results.map((result) => result.build?.outcome ?? "check only").join(", ");
  lines.push(`  builds: ${outcomes}`);
  const building = results.filter((result) => result.leftBuilding.length > 0).length;
  lines.push(`  sources left building in ${building}/${results.length} run(s)`);
  for (const label of labels) {
    const passes = results.filter((result) => result.steps.some((step) => step.label === label && step.pass)).length;
    lines.push(`  ${label.padEnd(width)}  ${passes}/${results.length}`);
  }
  return lines.join("\n");
}
