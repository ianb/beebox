import { z } from "zod";

const resultSchema = z.object({
  status: z.enum(["status", "current", "applied", "attention", "deferred", "no-manifest", "deferred-repair", "needs-procedure", "failed", "commit-failed"]),
  holders: z.array(z.object({ pid: z.number(), reason: z.string(), since: z.string() })).optional(),
  pending: z.array(z.string()).optional(), questions: z.array(z.string()).optional(),
  manifest: z.boolean().optional(), failed: z.string().optional(),
  procedure: z.string().optional(), recoveryRef: z.string().optional(),
  question: z.string().optional(), error: z.string().optional(), sessionId: z.string().optional(),
  applied: z.array(z.object({ name: z.string(), partial: z.boolean(), question: z.string().optional(), sessionId: z.string().optional() })).optional(),
});
export const RESULT_PREFIX = "BBX_CONVERGENCE_RESULT ";
/** A box may defer to its own live work for this long before the deferral is reported. */
const DEFERRAL_REPORT_MS = 24 * 60 * 60_000;

/** `--status --json` (dry run): quiet only for a seeded manifest with nothing pending or asked. */
function statusDetail(result: z.infer<typeof resultSchema>, exitCode: number | null): string | null {
  if (result.manifest === undefined || !result.pending || !result.questions) return "Incomplete migration status";
  if (exitCode !== 0) return `Status command failed (exit ${String(exitCode)})`;
  if (result.manifest && result.pending.length === 0 && result.questions.length === 0) return null;
  return `manifest=${String(result.manifest)}; pending: ${result.pending.join(", ") || "none"}; questions: ${result.questions.join(", ") || "none"}`;
}

/** A deferral is routine until the same box has held work for a day. */
function deferredDetail(holders: { pid: number; reason: string; since: string }[] | undefined, exitCode: number | null): string | null {
  if (!holders || exitCode !== 0) return `Incomplete deferred result (exit ${String(exitCode)})`;
  const heldMs = Date.now() - Math.min(...holders.map((holder) => Date.parse(holder.since)));
  if (!(heldMs >= DEFERRAL_REPORT_MS)) return null;
  const held = holders.map((holder) => `${holder.reason} (pid ${String(holder.pid)}, since ${holder.since})`).join(", ");
  return `deferred; the box has held work for ${String(Math.round(heldMs / 3_600_000))}h: ${held}`;
}

/** Diagnostics precede the final framed stdout JSON. Invalid output is unknown. */
function parseFramed(output: string, exitCode: number | null): z.infer<typeof resultSchema> | string {
  const line = output.trimEnd().split("\n").at(-1);
  if (!line?.startsWith(RESULT_PREFIX)) return `Unknown result (exit ${String(exitCode)}): ${output.slice(-1500)}`;
  try { return resultSchema.parse(JSON.parse(line.slice(RESULT_PREFIX.length))); }
  catch (error) { return `Invalid convergence JSON: ${String(error).slice(0, 500)}`; }
}

/**
 * Why the check never produced a result (sudo refused, no engine, an env file
 * gone), else null. Null says only that the box answered; `resultDetail` reads
 * what it said. Reporting these as unconverged hid a check broken for every
 * production box for days behind real local findings.
 */
export function checkFailure(output: string, exitCode: number | null): string | null {
  const parsed = parseFramed(output, exitCode);
  return typeof parsed === "string" ? parsed : null;
}

export function resultDetail(output: string, exitCode: number | null): string | null {
  const result = parseFramed(output, exitCode);
  if (typeof result === "string") return result;
  if (result.status === "status") return statusDetail(result, exitCode);
  if (result.status === "deferred") return deferredDetail(result.holders, exitCode);
  const partial = result.applied?.filter((entry) => entry.partial) ?? [];
  if (partial.length > 0) return `Partial conversion: ${partial.map((entry) => [entry.name, entry.question, entry.sessionId].filter(Boolean).join("; ")).join(", ")}`;
  if (result.status === "applied" && !result.applied) return "Incomplete applied result";
  if ((result.status === "current" || result.status === "applied") && exitCode === 0 && !result.questions?.length) return null;
  return [result.status, result.failed, result.procedure, result.error, result.recoveryRef,
    result.question, result.sessionId, ...(result.questions ?? []), `exit ${String(exitCode)}`].filter(Boolean).join("; ");
}

// ssh exits 255 for its own failures. Only a failure to reach the host means the
// machine is offline; "Connection refused" means the host answered, so it is real.
const SSH_UNREACHABLE = /^ssh: (?:connect to host \S+ port \d+: (?:Network is unreachable|No route to host|Operation timed out|Connection timed out)|Could not resolve hostname \S+: .+)$/mu;
/** Unreachable production is routine (this laptop is offline) until it lasts this long. */
const UNREACHABLE_REPORT_MS = 24 * 60 * 60_000;

/** The ssh diagnostic line when the server was never reached, else null. */
export function sshUnreachable(exitCode: number | null, output: string): string | null {
  return exitCode === 255 ? (SSH_UNREACHABLE.exec(output)?.[0] ?? null) : null;
}

/** Quiet while production has been unreachable for less than a day. */
export function unreachableDetail(since: number, opts: { now: number; line: string }): string | null {
  const elapsed = opts.now - since;
  return elapsed < UNREACHABLE_REPORT_MS ? null : `Production unreachable for ${String(Math.round(elapsed / 3_600_000))}h: ${opts.line}`;
}

const healthSchema = z.object({
  boxChecks: z.array(z.object({ name: z.string(), message: z.string() })),
});
const CONNECTOR_CHECK = /^connector-activity(?::|$)/u;

/**
 * The connector warnings in one production box's framed `bbx health --json`
 * output: every `connector-activity:<name>` check (a connector quiet or failing,
 * not dismissed) and the bare `connector-activity` check (a damaged record).
 * The exit code is not consulted: health prints its JSON and then exits 1 for
 * unrelated failures. Null when there is no JSON to read.
 */
export function connectorWarnings(output: string): string[] | null {
  const start = output.indexOf(RESULT_PREFIX);
  if (start === -1) return null;
  const framed = output.slice(start + RESULT_PREFIX.length);
  const open = framed.indexOf("{");
  if (open === -1) return null;
  let json: unknown;
  // Invalid JSON is an unreadable box; the caller reports it with the output.
  try { json = JSON.parse(framed.slice(open)); }
  catch (_error) { return null; }
  const parsed = healthSchema.safeParse(json);
  if (!parsed.success) return null;
  return parsed.data.boxChecks.filter((check) => CONNECTOR_CHECK.test(check.name)).map((check) => check.message);
}

export interface ConvergenceAlert {
  condition: "unconverged" | "check-failed" | "prod-unreachable" | "prod-connector-activity";
  title: string;
  message: string;
}

/**
 * What a run reports, as standing conditions the alert store updates in
 * place. The keys never include the finding text: the set of boxes that need
 * work changes run to run (and prod lines drop out whenever the laptop is
 * offline), and a key built from it made every change a new alert — ten open
 * for one `needs-procedure` condition in two days.
 *
 * `keep` is every condition that stays open; the run resolves the rest. A run
 * that did not check every box (`convergenceCoverage`) keeps `unconverged` open
 * even when every box it did check is clean.
 *
 * `check-failed` carries checks that could not run. It says nothing about the
 * box, so it is separate from `unconverged` and from connector warnings. It
 * resolves only on a run with complete coverage: a run that skipped a box has
 * not shown that its check recovered.
 *
 * `prod-connector-activity` carries production connectors that are quiet or
 * failing (`connectorFindings`). It resolves only on a run that read every
 * production box's health (`connectorCoverage`): a failed inventory, an
 * unreachable server or one unreadable box keeps it open.
 */
export function reportPlan(input: {
  findings: readonly string[];
  checkFailures: readonly string[];
  unreachableDetail: string | null;
  convergenceCoverage: boolean;
  connectorFindings: readonly string[];
  connectorCoverage: boolean;
}): { alerts: ConvergenceAlert[]; keep: string[] } {
  const alerts: ConvergenceAlert[] = [];
  if (input.findings.length > 0) {
    alerts.push({
      condition: "unconverged",
      title: `Box convergence: ${String(input.findings.length)} finding${input.findings.length === 1 ? "" : "s"}`,
      message: input.findings.map((finding) => `- ${finding}`).join("\n"),
    });
  }
  if (input.checkFailures.length > 0) {
    const count = input.checkFailures.length;
    alerts.push({
      condition: "check-failed",
      title: `Box convergence: ${String(count)} check${count === 1 ? "" : "s"} could not run`,
      message: input.checkFailures.map((failure) => `- ${failure}`).join("\n"),
    });
  }
  if (input.unreachableDetail !== null) {
    alerts.push({ condition: "prod-unreachable", title: "Box convergence: production unreachable", message: input.unreachableDetail });
  }
  if (input.connectorFindings.length > 0) {
    const count = input.connectorFindings.length;
    alerts.push({
      condition: "prod-connector-activity",
      title: `Production connectors: ${String(count)} warning${count === 1 ? "" : "s"}`,
      message: input.connectorFindings.map((finding) => `- ${finding}`).join("\n"),
    });
  }
  const keep: string[] = alerts.map((alert) => alert.condition);
  if (!input.convergenceCoverage && !keep.includes("unconverged")) keep.push("unconverged");
  if ((!input.convergenceCoverage || !input.connectorCoverage) && !keep.includes("check-failed")) keep.push("check-failed");
  if (!input.connectorCoverage && !keep.includes("prod-connector-activity")) keep.push("prod-connector-activity");
  return { alerts, keep };
}

/** A production box is /var/lib/beebox/<slug>/box, owned by bbx-<slug>. */
const PROD_BOX_ROOT = /^\/var\/lib\/beebox\/([a-z0-9][a-z0-9-]{0,27})\/box$/u;

class NotProdBoxRootError extends Error {
  constructor() {
    super("Not a production box root");
    this.name = "NotProdBoxRootError";
  }
}

/**
 * The remote command that runs the box's installed CLI as the box's own user
 * with the units' env and umask, framed for `checkFailure` and `resultDetail`.
 * Same invocation as the deploy's repair (deploy/deploy.sh). A root outside the
 * layout throws: there is no user to run it as.
 */
export function prodBoxCommand(root: string, run: { cliArgs: readonly string[]; timeoutSeconds: number }): string {
  const slug = PROD_BOX_ROOT.exec(root)?.[1];
  if (slug === undefined) throw new NotProdBoxRootError();
  const command = ["node", "node_modules/beebox/dist/cli.mjs", ...run.cliArgs].map(shellQuote).join(" ");
  const remote = `set -a; source /etc/beebox/box.env || exit; set +a; unset BBX_BOX_WORK NODE_COMPILE_CACHE; export NODE_DISABLE_COMPILE_CACHE=1; umask 0007; cd ${shellQuote(root)} || exit; timeout --kill-after=5s ${String(run.timeoutSeconds)}s bash -c ${shellQuote(framedCommand(command))}`;
  return `sudo -n -u bbx-${slug} -H bash -lc ${shellQuote(remote)}`;
}

/** Shell arguments are data, including paths read from the remote registry. */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}
/** The result goes out on one line: the schedule runner keeps only an output's
 *  last 400 lines, and a production box's pretty-printed `health --json` is
 *  longer than that, so a multi-line result lost its prefix line (2026-11-22).
 *  Newlines in JSON output are whitespace, so joining them keeps it valid. */
export function framedCommand(command: string): string {
  return `result=$(${command}); code=$?\nprintf '%s%s\\n' ${shellQuote(RESULT_PREFIX)} "\${result//$'\\n'/ }"\nexit "$code"`;
}
