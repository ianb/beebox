/**
 * One build eval run: build (copy the box, strip its sources, hand the
 * builder the request) and then check (run the scheduler phase on a second
 * copy, so the built copy stays as the builder left it). `checkBuilt` runs
 * only the check against a box built earlier.
 */

import { readFile, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { bbx } from "./bbx.js";
import { addProcedure, copyBox, makeRunDir, removeRunDir, requestPort, stripSources } from "./box.js";
import { summarizeBuildLog, type BuildSummary } from "./build-log.js";
import { startFixtureServer, type FixtureServer } from "./fixture-server.js";
import type { Scenario } from "../scenario.js";
import { runSchedulerPhase, type SchedulerPhaseResult } from "./scheduler-phase.js";

const BUILD_TIMEOUT_MS = 60 * 60_000;

export interface BuildResult extends BuildSummary {
  log: string;
  /** Requests the builder made to the fixture site. */
  requests: number;
  removedSources: string[];
}

export interface RunResult extends SchedulerPhaseResult {
  scenario: string;
  run: number;
  /** The box as the builder left it; deleted after the run unless kept. */
  built: string;
  /** The copy the steps ran against; deleted after the run unless kept. */
  checked: string;
  kept: boolean;
  base: string;
  build: BuildResult | null;
  pass: boolean;
}

interface RunOptions {
  scenario: Scenario;
  /** This run's output directory. */
  outDir: string;
  keep: boolean;
  run: number;
}

class NoFixtureUrlError extends Error {
  readonly box: string;
  constructor(box: string) {
    super(`the build procedure in ${box} names no http://127.0.0.1:<port> URL, so the fixture site cannot be served where the build read it`);
    this.name = "NoFixtureUrlError";
    this.box = box;
  }
}

async function checkPhase({ scenario, server, box, outDir, now }: { scenario: Scenario; server: FixtureServer; box: string; outDir: string; now: Date }): Promise<SchedulerPhaseResult> {
  server.reset(scenario.site({ base: server.base, now }));
  const tickLog = path.join(outDir, "ticks.log");
  await writeFile(tickLog, "");
  const phase = await runSchedulerPhase({ box, steps: scenario.steps({ base: server.base, now }), server, tickLog });
  const requestLog = server.requests.map((r) => `${r.at} ${r.method} ${r.url} ${String(r.outcome)}`).join("\n");
  await writeFile(path.join(outDir, "requests.log"), `${requestLog}\n`);
  return phase;
}

async function finish(result: RunResult, { outDir, runDir }: { outDir: string; runDir: string }): Promise<RunResult> {
  await writeFile(path.join(outDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  if (!result.kept) await removeRunDir(runDir);
  return result;
}

/** Build from the request in a copy of `box`, then check what was built. */
export async function buildAndCheck(box: string, options: RunOptions): Promise<RunResult> {
  const { scenario, outDir, keep, run } = options;
  const now = new Date();
  const server = await startFixtureServer({ files: {} }, { port: 0 });
  const runDir = await makeRunDir();
  try {
    server.reset(scenario.site({ base: server.base, now }));
    const built = path.join(runDir, "built");
    await copyBox(box, built);
    const removedSources = await stripSources(built);
    await addProcedure(built, scenario.request(server.base));
    const log = path.join(outDir, "build.log");
    console.log(`  building in ${built} (log: ${log}) ...`);
    await bbx(["procedure", "run", "build-eval"], { cwd: built, logFile: log, timeoutMs: BUILD_TIMEOUT_MS });
    const build: BuildResult = { ...summarizeBuildLog(await readFile(log, "utf-8")), log, requests: server.requests.length, removedSources };

    const checked = path.join(runDir, "checked");
    await copyBox(built, checked);
    const phase = await checkPhase({ scenario, server, box: checked, outDir, now });
    const pass = phase.steps.every((step) => step.pass);
    return await finish({ scenario: scenario.name, run, built, checked, kept: keep, base: server.base, build, pass, ...phase }, { outDir, runDir });
  } finally {
    await server.close();
  }
}

/** Run the steps against a copy of a box built earlier, serving the site on the port its build read. */
export async function checkBuilt(built: string, options: RunOptions): Promise<RunResult> {
  const { scenario, outDir, keep, run } = options;
  const port = await requestPort(built);
  if (port === null) throw new NoFixtureUrlError(built);
  const server = await startFixtureServer({ files: {} }, { port });
  const runDir = await makeRunDir();
  try {
    const checked = path.join(runDir, "checked");
    await copyBox(built, checked);
    const phase = await checkPhase({ scenario, server, box: checked, outDir, now: new Date() });
    const pass = phase.steps.every((step) => step.pass);
    return await finish({ scenario: scenario.name, run, built, checked, kept: keep, base: server.base, build: null, pass, ...phase }, { outDir, runDir });
  } finally {
    await server.close();
  }
}
