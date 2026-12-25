/**
 * `replay-bench report`: summarizes run files as a table and writes the data
 * behind `dev/apps/cost-speed/`. plan:fast-cheap-box
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { buildPageData, pageJson } from "./report/page-data.js";
import { readRuns } from "./report/read-runs.js";
import { summarize } from "./report/summary.js";
import { summaryTable } from "./report/table.js";

const DEFAULT_PAGE = join(PACKAGE_ROOT, "..", "dev", "apps", "cost-speed");
const DEFAULT_BASELINE = "opus";

class ReportUsageError extends Error {
  constructor() {
    super("Usage: replay-bench report --runs <file or dir> [--runs ...] [--baseline <arm>] [--page <dir>]");
    this.name = "ReportUsageError";
  }
}

export async function runReportCommand(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      runs: { type: "string", multiple: true },
      /** The arm that stands for how a box runs today. */
      baseline: { type: "string" },
      page: { type: "string" },
    },
  });
  if (values.runs === undefined) throw new ReportUsageError();
  const runs = await readRuns(values.runs);
  console.log(summaryTable(summarize(runs)));

  const json = pageJson(buildPageData(runs, values.baseline ?? DEFAULT_BASELINE));
  const page = resolve(values.page ?? DEFAULT_PAGE);
  await mkdir(page, { recursive: true });
  const file = join(page, "data.json");
  await writeFile(file, json);
  console.log(`\nWrote ${file}`);
}
