/** The report as plain text, for a terminal. */

import type { Spread, Summary } from "./summary.js";

const HEADINGS = ["job", "setup", "runs", "first words", "answer starts", "all done", "cost per run", "checks", "problems"];

function range(value: Spread | null, format: (n: number) => string): string {
  if (value === null) return "-";
  if (value.count === 1) return format(value.median);
  return `${format(value.median)} (${format(value.low)} to ${format(value.high)})`;
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

function dollars(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

function costText({ cost, unpricedRuns }: Summary): string {
  if (unpricedRuns === 0) return range(cost, dollars);
  if (cost === null) return "no listed price";
  return `${range(cost, dollars)}; ${unpricedRuns} with no listed price`;
}

function problems(summary: Summary): string {
  const found = [
    { count: summary.criticalFailures, name: "critical check failures" },
    { count: summary.missingAnswers, name: "missing answers" },
    { count: summary.errors, name: "runs that broke off" },
  ].filter((problem) => problem.count > 0);
  return found.length === 0 ? "none" : found.map((problem) => `${problem.name}: ${problem.count}`).join(", ");
}

function runsText({ runs, timedRuns, tooFewRuns }: Summary): string {
  const timed = timedRuns === runs ? "" : `, ${timedRuns} timed`;
  return `${runs}${timed}${tooFewRuns ? " (too few to conclude from)" : ""}`;
}

export function summaryTable(summaries: Summary[]): string {
  const rows = [
    HEADINGS,
    ...summaries.map((summary) => [
      summary.jobType,
      summary.armId,
      runsText(summary),
      range(summary.firstVisible, seconds),
      range(summary.answer, seconds),
      range(summary.settled, seconds),
      costText(summary),
      `${summary.checksPassed}/${summary.checksTotal}`,
      problems(summary),
    ]),
  ];
  const widths = HEADINGS.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ").trimEnd()).join("\n");
}
