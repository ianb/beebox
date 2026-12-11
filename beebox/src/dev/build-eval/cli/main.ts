/**
 * Build evals: can a box agent that knows only the box's guidance build a
 * working system from a person's plain request? Guide: docs/testing/build-evals.md.
 *
 *   pnpm build-eval list
 *   pnpm build-eval run <scenario> --box <standalone box> [--runs N] [--keep] [--out <dir>]
 *   pnpm build-eval check <scenario> --built <built box> [--keep] [--out <dir>]
 */

import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { formatRun, formatSummary } from "./report.js";
import { buildAndCheck, checkBuilt, type RunResult } from "./run.js";
import { SCENARIOS } from "../scenarios.js";

const DEFAULT_OUT = path.join(PACKAGE_ROOT, "src", "dev", "reports", "build-eval");
const USAGE = `Usage:
  pnpm build-eval list
  pnpm build-eval run <scenario> --box <standalone box> [--runs N] [--keep] [--out <dir>]
  pnpm build-eval check <scenario> --built <built box> [--keep] [--out <dir>]`;

/** A command line this tool cannot run: what is wrong with it. */
interface UsageProblem {
  problem: string;
}

function list(): void {
  const width = Math.max(...SCENARIOS.list.map((scenario) => scenario.name.length));
  for (const scenario of SCENARIOS.list) console.log(`${scenario.name.padEnd(width)}  ${scenario.summary}`);
}

interface Parsed {
  command: "run" | "check";
  scenarioName: string;
  target: string;
  runs: number;
  keep: boolean;
  out: string;
}

function parse(argv: string[]): Parsed | "list" | UsageProblem {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { box: { type: "string" }, built: { type: "string" }, runs: { type: "string" }, keep: { type: "boolean" }, out: { type: "string" } },
  });
  const [command, scenarioName] = positionals;
  if (command === "list") return "list";
  if (command !== "run" && command !== "check") return { problem: `unknown command: ${command ?? "(none)"}` };
  if (scenarioName === undefined) return { problem: "name a scenario (pnpm build-eval list)" };
  const target = command === "run" ? values.box : values.built;
  if (target === undefined) return { problem: command === "run" ? "run needs --box" : "check needs --built" };
  const runs = values.runs === undefined ? 1 : Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) return { problem: "--runs takes a whole number of at least 1" };
  if (command === "check" && runs !== 1) return { problem: "check runs once" };
  return { command, scenarioName, target: path.resolve(target), runs, keep: values.keep === true, out: path.resolve(values.out ?? DEFAULT_OUT) };
}

async function main(): Promise<void> {
  const parsed = parse(process.argv.slice(2));
  if (parsed === "list") {
    list();
    return;
  }
  const scenario = "problem" in parsed ? undefined : SCENARIOS.get(parsed.scenarioName);
  if ("problem" in parsed || scenario === undefined) {
    console.error(`${"problem" in parsed ? parsed.problem : `no scenario named ${parsed.scenarioName}`}\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  const stamp = new Date().toISOString().replaceAll(/[.:]/g, "-");
  const outRoot = path.join(parsed.out, `${scenario.name}-${parsed.command}-${stamp}`);
  const results: RunResult[] = [];
  for (let run = 1; run <= parsed.runs; run++) {
    const outDir = path.join(outRoot, `run-${run}`);
    await mkdir(outDir, { recursive: true });
    console.log(`${scenario.name} run ${run} of ${parsed.runs}: output in ${outDir}`);
    const options = { scenario, outDir, keep: parsed.keep, run };
    const result = parsed.command === "run" ? await buildAndCheck(parsed.target, options) : await checkBuilt(parsed.target, options);
    console.log(formatRun(result));
    results.push(result);
  }
  if (results.length > 1) console.log(formatSummary(results));
  await writeFile(path.join(outRoot, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
  if (results.some((result) => !result.pass)) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
