/**
 * Run what the build made, with no agent: for each step, change the fixture
 * site, tick the build's schedule cards at the step's box time, and check
 * notices, files, `bbx source status` and the site's request log.
 */

import { appendFile, readFile } from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../../shared/error-guards.js";
import { bbx } from "./bbx.js";
import { addedSources, filesUnder, preBuildCommit, scheduleCards, sourceStates } from "./box.js";
import { resolveBoxTime } from "./box-time.js";
import { evaluateStep, stepEvidence, type CheckResult, type ObservedFile } from "./expectations.js";
import type { FixtureServer } from "./fixture-server.js";
import { lineCount, noticesAfter, type Notice } from "./notices.js";
import type { Step } from "../scenario.js";
import { classifyAddedSchedules, schedulesToTick, type AddedSchedule } from "./schedules.js";

export interface StepResult {
  label: string;
  pass: boolean;
  evidence: string;
  boxTime: string | null;
  /** The cards ticked, each with the tick's exit status. */
  ticked: { name: string; forced: boolean; code: number | null }[];
  notices: Notice[];
  requests: number;
  checks: CheckResult[];
}

export interface SchedulerPhaseResult {
  schedules: AddedSchedule[];
  sources: string[];
  /** Sources still `operating: building` when the steps began: the builder never ran `bbx source start`, so their watches only print. */
  leftBuilding: string[];
  steps: StepResult[];
}

interface PhaseInput {
  box: string;
  steps: Step[];
  server: FixtureServer;
  /** Every tick's output is appended here. */
  tickLog: string;
}

async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, "utf-8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return "";
    throw e;
  }
}

async function sourceStatus(box: string, sources: string[]): Promise<string> {
  const parts: string[] = [];
  for (const name of sources) {
    const result = await bbx(["source", "status", name], { cwd: box });
    parts.push(result.output.trim());
  }
  return parts.join("\n");
}

interface StepContext extends PhaseInput {
  schedules: AddedSchedule[];
  sources: string[];
  phaseStart: Date;
}

async function runStep(step: Step, context: StepContext): Promise<StepResult> {
  const { box, server, tickLog, schedules, sources } = context;
  for (const mutation of step.site ?? []) server.apply(mutation);
  const boxTime = resolveBoxTime(step.time, context.phaseStart);
  const notificationsFile = path.join(box, ".beebox", "notifications.jsonl");
  const mark = lineCount(await readText(notificationsFile));
  const requestsBefore = server.requests.length;

  const ticked: StepResult["ticked"] = [];
  for (const card of schedulesToTick(schedules, step.tick)) {
    const forced = !card.oneTime && step.due !== true;
    const args = ["tick", "--script", card.name, ...(forced ? ["--force"] : [])];
    const result = await bbx(args, { cwd: box, boxTime });
    await appendFile(tickLog, `=== ${step.label}: ${card.name}${forced ? " (forced)" : ""} at ${boxTime ?? "real time"}, exit ${String(result.code)}\n${result.output}\n`);
    ticked.push({ name: card.name, forced, code: result.code });
  }

  const notices = noticesAfter(await readText(notificationsFile), mark);
  const requests = server.requests.length - requestsBefore;
  const files: Record<string, ObservedFile[]> = {};
  for (const expected of step.expect.files ?? []) files[expected.dir] = await filesUnder(box, expected.dir);
  const status = step.expect.sourceStatus === undefined ? "" : await sourceStatus(box, sources);
  const checks = evaluateStep(step.expect, { notices, files, sourceStatus: status, requests });
  if (ticked.length === 0) checks.push({ check: "ticked", pass: false, evidence: `the build added no ${step.tick} schedule card to tick` });
  return {
    label: step.label,
    pass: checks.every((check) => check.pass),
    evidence: stepEvidence(checks),
    boxTime: boxTime ?? null,
    ticked,
    notices,
    requests,
    checks,
  };
}

/** Run every step in order against a built box (the copy the steps may change). */
export async function runSchedulerPhase(input: PhaseInput): Promise<SchedulerPhaseResult> {
  const commit = await preBuildCommit(input.box);
  const schedules = classifyAddedSchedules(await scheduleCards(input.box, commit));
  const sources = await addedSources(input.box, commit);
  const states = await sourceStates(input.box, sources);
  const leftBuilding = sources.filter((name) => states[name] === "building");
  const context: StepContext = { ...input, schedules, sources, phaseStart: new Date() };
  const steps: StepResult[] = [];
  for (const step of input.steps) steps.push(await runStep(step, context));
  return { schedules, sources, leftBuilding, steps };
}
