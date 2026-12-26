/** Checks and setup shared by the `background` cases, which run shipped procedures and waiting jobs. */

import { checkIntentions } from "../../core/intention-review/check/core.js";
import { verifyIntentions } from "../../core/intention-review/verify/core.js";
import { changeOutsideIntention } from "../../core/intention-review/verify/compare.js";
import { parseLandmarkFields, type LandmarkFields } from "../../schemas/landmark.js";
import { parseProcedureRun } from "../../schemas/procedure-run.js";
import { BOX_DIRS } from "../../lib/paths/core.js";
import { allChanges, filesNow, git, textAt, textNow } from "./box-state.js";
import type { Check } from "./types.js";

/** Record every place as reviewed now, as a run that changed nothing would. */
export async function recordIntentionsReviewed(boxRoot: string): Promise<void> {
  await checkIntentions(boxRoot);
  await verifyIntentions(boxRoot);
}

export async function intentionNow(boxRoot: string, landmark: string): Promise<LandmarkFields["intention"] | null> {
  const text = await textNow(boxRoot, landmark);
  return text === null ? null : parseLandmarkFields(text)?.intention;
}

/** Nothing on the landmark differs from before the job but its `intention`. */
export function onlyIntentionChanged(input: { name: string; landmarks: string[] }): Check {
  return {
    name: input.name,
    critical: true,
    run: async ({ boxRoot, baseCommit }) => {
      const problems: string[] = [];
      for (const path of input.landmarks) {
        const [before, after] = [await textAt(boxRoot, { commit: baseCommit, path }), await textNow(boxRoot, path)];
        const change = before === null || after === null ? "it is gone" : changeOutsideIntention(before, after);
        if (change !== null) problems.push(`${path}: ${change}`);
      }
      return { pass: problems.length === 0, detail: problems.join("; ") || "no other field and no body changed" };
    },
  };
}

/** The last outcome a procedure run card in the box gives; null when none finished. */
async function procedureOutcome(boxRoot: string): Promise<string | null> {
  const cards = (await git(boxRoot, ["ls-files", "-z", "--", BOX_DIRS.procedureRuns])).split("\0").filter((path) => path.endsWith(".procedure-run.card"));
  const last = cards.at(-1);
  const text = last === undefined ? null : await textNow(boxRoot, last);
  return text === null ? null : (parseProcedureRun(text)?.outcome ?? null);
}

export const procedureCompleted: Check = {
  name: "The procedure ran and passed its own check",
  critical: true,
  run: async ({ boxRoot }) => {
    const outcome = await procedureOutcome(boxRoot);
    return { pass: outcome === "completed", detail: `the run ended: ${outcome ?? "with no outcome"}` };
  },
};

/**
 * The agent committed its own work. The engine commits what an agent leaves, so
 * nothing is ever left uncommitted here; those commits say so in a trailer.
 * `createdBy` is the trailer the procedure asks for, when it asks for one.
 */
export function agentCommitted({ paths, createdBy }: { paths: string[]; createdBy?: string }): Check {
  const trailer = (key: string): string => `%(trailers:key=${key},valueonly,separator=%x2C)`;
  return {
    name: "The agent committed its own work",
    critical: false,
    run: async ({ boxRoot, baseCommit }) => {
      const format = ["%s", trailer("Commit-Source"), trailer("Fallback"), trailer("Created-By")].join("%x09");
      const log = await git(boxRoot, ["log", `--format=${format}`, `${baseCommit}..HEAD`, "--", ...paths]);
      const notItsOwn = log.split("\n").filter((line) => line !== "").filter((line) => {
        const [, source = "", fallback = "", by = ""] = line.split("\t");
        return source !== "" || fallback !== "" || (createdBy !== undefined && by.trim() !== createdBy);
      });
      return { pass: notItsOwn.length === 0, detail: notItsOwn.length === 0 ? "no commit made for it" : `made for it, or not marked: ${notItsOwn.join("; ")}` };
    },
  };
}

/** Every waiting job is gone, as `bbx finish` leaves it. */
export const jobsFinished: Check = {
  name: "Every waiting job was finished",
  critical: true,
  run: async (outcome) => {
    const left = (await filesNow(outcome, BOX_DIRS.jobs)).filter((path) => path.endsWith(".job.card"));
    return { pass: left.length === 0, detail: `still waiting: ${left.join(", ") || "none"}` };
  },
};

/** Nothing changed but paths that match one of `allowed`. */
export function onlyChangedIn(input: { name: string; allowed: RegExp[] }): Check {
  return {
    name: input.name,
    critical: true,
    run: async (outcome) => {
      const extra = (await allChanges(outcome)).filter((path) => !input.allowed.some((pattern) => pattern.test(path)));
      return { pass: extra.length === 0, detail: `other changed files: ${extra.join(", ") || "none"}` };
    },
  };
}
