/** Reading `bin/doctor.ts --json` for the daily doctor (`run.ts`). */

import { z } from "zod";

const reportSchema = z.object({
  ok: z.boolean(),
  checks: z.array(z.object({ name: z.string(), ok: z.boolean(), detail: z.string(), remedy: z.string().nullable() })).min(1),
});

export interface FailedCheck {
  name: string;
  detail: string;
  remedy: string;
}

export class DoctorReportError extends Error {
  constructor(readonly output: string) {
    super(`bin/doctor.ts --json did not print a report: ${output}`);
    this.name = "DoctorReportError";
  }
}

/** The failed checks. A doctor that crashed prints no report, and that throws. */
export function parseReport(output: { stdout: string; stderr: string }): FailedCheck[] {
  let json: unknown;
  try {
    json = JSON.parse(output.stdout);
  } catch (_e) {
    // Not JSON: doctor crashed, and its stderr says why.
    throw new DoctorReportError(output.stderr.trim());
  }
  const report = reportSchema.safeParse(json);
  if (!report.success) throw new DoctorReportError(report.error.message);
  return report.data.checks
    .filter((check) => !check.ok)
    .map((check) => ({ name: check.name, detail: check.detail, remedy: check.remedy ?? "none given" }));
}

/** A check's alert condition: its name as a slug. */
export function conditionOf(name: string): string {
  return name.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-").replaceAll(/^-|-$/gu, "");
}
