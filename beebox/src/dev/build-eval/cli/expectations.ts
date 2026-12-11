/**
 * Compare what one step observed with what the scenario expects. Pure: the
 * scheduler phase gathers the observations, this decides pass or fail and
 * writes the evidence line for each check.
 */

import { noticeText, type Notice } from "./notices.js";
import type { CountExpectation, FileExpectation, StepExpectations } from "../scenario.js";

export interface ObservedFile {
  /** Relative to the expectation's `dir`. */
  path: string;
  text: string;
}

export interface StepObservation {
  notices: Notice[];
  /** Files under each expectation's `dir`, keyed by that dir. */
  files: Record<string, ObservedFile[]>;
  /** The joined `bbx source status` output of the build's sources. */
  sourceStatus: string;
  requests: number;
}

export interface CheckResult {
  check: string;
  pass: boolean;
  evidence: string;
}

function countMatches(count: number, expected: CountExpectation): boolean {
  if (typeof expected === "number") return count === expected;
  return (expected.min === undefined || count >= expected.min) && (expected.max === undefined || count <= expected.max);
}

function describeCount(expected: CountExpectation): string {
  if (typeof expected === "number") return String(expected);
  if (expected.min !== undefined && expected.max !== undefined) return `${expected.min} to ${expected.max}`;
  if (expected.min !== undefined) return `at least ${expected.min}`;
  return expected.max === undefined ? "any number" : `at most ${expected.max}`;
}

/** One line per notice for the evidence: its title, cut short. */
export function noticeTitles(notices: Notice[]): string {
  if (notices.length === 0) return "none";
  return notices.map((notice) => JSON.stringify(notice.title.slice(0, 80))).join(", ");
}

function fileCheck(expected: FileExpectation, files: ObservedFile[]): CheckResult {
  const found = files.filter((file) => expected.name.test(file.path) && (expected.contains === undefined || expected.contains.test(file.text)));
  const what = `${expected.dir}/ ${String(expected.name)}${expected.contains === undefined ? "" : ` containing ${String(expected.contains)}`}`;
  const pass = expected.present ? found.length > 0 : found.length === 0;
  const names = found.map((file) => file.path).join(", ");
  return { check: `file ${expected.present ? "present" : "absent"}`, pass, evidence: `${what}: ${found.length === 0 ? "none" : names}` };
}

export function evaluateStep(expect: StepExpectations, observed: StepObservation): CheckResult[] {
  const results: CheckResult[] = [];
  const texts = observed.notices.map(noticeText);
  if (expect.notices !== undefined) {
    results.push({
      check: "notices",
      pass: countMatches(observed.notices.length, expect.notices),
      evidence: `${observed.notices.length} new notice(s), expected ${describeCount(expect.notices)}: ${noticeTitles(observed.notices)}`,
    });
  }
  for (const pattern of expect.noticeIncludes ?? []) {
    const pass = texts.some((text) => pattern.test(text));
    results.push({ check: "notice includes", pass, evidence: `${String(pattern)} ${pass ? "found" : "not found"} in ${observed.notices.length} new notice(s)` });
  }
  for (const pattern of expect.noticeExcludes ?? []) {
    const hit = texts.find((text) => pattern.test(text));
    results.push({ check: "notice excludes", pass: hit === undefined, evidence: hit === undefined ? `${String(pattern)} absent` : `${String(pattern)} found in ${JSON.stringify(hit.slice(0, 120))}` });
  }
  for (const expected of expect.files ?? []) {
    results.push(fileCheck(expected, observed.files[expected.dir] ?? []));
  }
  for (const pattern of expect.sourceStatus ?? []) {
    const pass = pattern.test(observed.sourceStatus);
    const firstLine = observed.sourceStatus.split("\n").find((line) => pattern.test(line)) ?? observed.sourceStatus.split("\n")[0] ?? "";
    results.push({ check: "source status", pass, evidence: `${String(pattern)} ${pass ? "in" : "not in"} status: ${firstLine.trim().slice(0, 120)}` });
  }
  if (expect.maxRequests !== undefined) {
    results.push({ check: "requests", pass: observed.requests <= expect.maxRequests, evidence: `${observed.requests} request(s) to the site, at most ${expect.maxRequests}` });
  }
  return results;
}

/** The step's one evidence line: the failed checks when any failed, otherwise every check. */
export function stepEvidence(checks: CheckResult[]): string {
  const failed = checks.filter((check) => !check.pass);
  return (failed.length > 0 ? failed : checks).map((check) => check.evidence).join("; ");
}
