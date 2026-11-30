// `cli perf`'s arguments, and the command's console output: the text summary
// and where the files went.
import { parseArgs } from "node:util";
import { CliError } from "../errors.js";
import { perfCommand } from "./run.js";
import { report } from "./report.js";
import { runToday } from "../events-file.js";

const USAGE = "usage: cli perf <sketch.ts> [--script steps.json] [--viewport 1512x945] [--dpr 2] [--warmup ms] [--repeat N] [--out dir] [--trace] [--dev] [--no-panel] [--headed] [--date YYYY-MM-DD]";

function positive(a: { value: string | undefined; fallback: number; name: string }): number {
  if (a.value === undefined) return a.fallback;
  const n = Number(a.value);
  if (!Number.isFinite(n) || n < 0) throw new CliError({ detail: `--${a.name} must be a number at least 0, got "${a.value}"` });
  return n;
}

function viewport(value: string | undefined): { width: number; height: number } {
  const m = /^(\d+)x(\d+)$/u.exec(value ?? "1512x945");
  if (m === null) throw new CliError({ detail: `--viewport must be WIDTHxHEIGHT in CSS pixels, got "${value ?? ""}"` });
  return { width: Number(m[1]), height: Number(m[2]) };
}

export async function perfCli(argv: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      script: { type: "string" },
      viewport: { type: "string" },
      dpr: { type: "string" },
      warmup: { type: "string" },
      repeat: { type: "string" },
      out: { type: "string" },
      trace: { type: "boolean" },
      dev: { type: "boolean" },
      "no-panel": { type: "boolean" },
      headed: { type: "boolean" },
      date: { type: "string" },
    },
  });
  const sketch = positionals[0];
  if (sketch === undefined || positionals.length > 1) throw new CliError({ detail: USAGE });
  const repeat = positive({ value: values.repeat, fallback: 3, name: "repeat" });
  if (!Number.isInteger(repeat) || repeat < 1) throw new CliError({ detail: `--repeat must be a whole number at least 1, got "${values.repeat ?? ""}"` });
  const out = values.out ?? "perf-out";
  const result = await perfCommand({
    sketch,
    script: values.script,
    viewport: viewport(values.viewport),
    dpr: positive({ value: values.dpr, fallback: 2, name: "dpr" }),
    warmup: positive({ value: values.warmup, fallback: 2000, name: "warmup" }),
    repeat,
    out,
    trace: values.trace === true,
    dev: values.dev === true,
    panel: values["no-panel"] !== true,
    headed: values.headed === true,
    today: runToday({ date: values.date, recorded: undefined }),
  });
  console.log(report(result));
  console.log(`${out}/perf.json, ${out}/summary.txt${result.options.trace ? `, ${out}/trace-<n>.json` : ""}`);
}
