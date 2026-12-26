/**
 * The daily doctor: `pnpm run doctor` with nobody watching.
 *
 * Doctor checks the installed tools, logins, deploy currency, production disk
 * and the scheduler. Nothing ran it until someone thought to, so a check could
 * fail for weeks unseen. Each failed check becomes one alert under its own
 * condition; a check that passes again closes its alert.
 *
 * Checks that failed are run a second time after a pause, because a laptop that
 * just woke has no network for a moment.
 *
 * It cannot report a scheduler that stopped: then this does not run either.
 */

import * as path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { execa } from "execa";
import { conditionOf, parseReport, type FailedCheck } from "./lib.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const SCHEDULES_CLI = path.join(REPO_ROOT, "bin", "schedules");
const RETRY_AFTER_MS = 60_000;

/** Doctor exits 1 when a check fails; its JSON is the answer either way. */
async function failedChecks(): Promise<FailedCheck[]> {
  const result = await execa("node", ["--import", "tsx", path.join(REPO_ROOT, "bin", "doctor.ts"), "--json"], {
    cwd: REPO_ROOT,
    reject: false,
  });
  return parseReport({ stdout: result.stdout, stderr: result.stderr });
}

let failed = await failedChecks();
if (failed.length > 0) {
  await delay(RETRY_AFTER_MS);
  failed = await failedChecks();
}

// The scheduler sets this for `bin/schedules run --dry-run`; a schedule script has no env module.
if (process.env["SCHEDULE_DRY_RUN"] === "1") {
  console.log(failed.length === 0 ? "[doctor] every check passes" : `[doctor] would alert: ${failed.map((check) => check.name).join(", ")}`);
  process.exit(0);
}

for (const check of failed) {
  const message = [`**${check.name}:** ${check.detail}`, "", `To fix: ${check.remedy}`, "", "Check again with `pnpm run doctor`."].join("\n");
  await execa(
    SCHEDULES_CLI,
    ["alert", "--priority", "normal", "--condition", conditionOf(check.name), "--title", `Doctor: ${check.name} check failed`, "--message", message],
    { stdio: "inherit" },
  );
}
await execa(SCHEDULES_CLI, ["resolve", ...failed.flatMap((check) => ["--except", conditionOf(check.name)])], { stdio: "inherit" });
