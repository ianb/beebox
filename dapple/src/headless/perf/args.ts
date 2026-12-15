import { readManifest } from "../moments.js";
import { join } from "node:path";
// `cli perf`'s arguments, and the command's console output: the text summary
// and where the files went.
import { parseArgs } from "node:util";
import { COMMANDS } from "../help.js";
import { CliError } from "../errors.js";
import { perfCommand } from "./run.js";
import { report } from "./report.js";
import { clockOptions } from "../inputs-file.js";

const USAGE = `usage: ${COMMANDS.perf.usage}`;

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
      clock: { type: "string" },
      zone: { type: "string" },
      renderer: { type: "string" },
    },
  });
  const sketch = positionals[0];
  if (sketch === undefined || positionals.length > 1) throw new CliError({ detail: USAGE });
  const repeat = positive({ value: values.repeat, fallback: 3, name: "repeat" });
  if (!Number.isInteger(repeat) || repeat < 1) throw new CliError({ detail: `--repeat must be a whole number at least 1, got "${values.repeat ?? ""}"` });
  const out = values.out ?? "perf-out";
  if (values.renderer !== undefined && values.renderer !== "svg" && values.renderer !== "gpu") throw new CliError({ detail: `--renderer is gpu or svg, got "${values.renderer}"` });
  readManifest(sketch);
  const result = await perfCommand({
    sketch: join(sketch, "figure.ts"),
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
    ...clockOptions({ date: values.date, instant: values.clock, zone: values.zone }, { today: undefined }),
    renderer: values.renderer === "svg" ? "svg" : "gpu",
  });
  console.log(report(result));
  console.log(`${out}/perf.json, ${out}/summary.txt${result.options.trace ? `, ${out}/trace-<n>.json` : ""}`);
}
