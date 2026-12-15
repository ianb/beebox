// SVG writes one file. Keep the fold’s temporary transcript and audio
// away from the destination, which may be the figure directory itself.
import { mkdtempSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { CliError } from "../errors.js";
import { COMMANDS } from "../help.js";
import type { parseCommand } from "./args.js";

type Parsed = ReturnType<typeof parseCommand>;

export async function svgCommand(parsed: Parsed, runSketch: (args: {
  sketchArg: string; outDir: string; values: Parsed["values"]; svgFile: string;
}) => Promise<void>): Promise<void> {
  const dir = parsed.positionals[1];
  const { values } = parsed;
  if (!dir || parsed.positionals.length !== 2 || Object.keys(values).some(k => !["moment", "out", "no-typecheck"].includes(k))) {
    throw new CliError({ detail: COMMANDS.svg.usage });
  }
  const file = resolve(values.out ?? basename(resolve(dir)) + ".svg");
  if (!file.endsWith(".svg")) throw new CliError({ detail: "svg --out needs a .svg file" });
  const outDir = mkdtempSync(join(tmpdir(), "dapple-svg-"));
  try {
    await runSketch({ sketchArg: dir, outDir, values, svgFile: file });
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}
