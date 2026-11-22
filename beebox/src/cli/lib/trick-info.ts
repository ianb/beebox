/**
 * What `bbx` knows about a trick without running it: its name, and the
 * `description` and `usage` string literals its `index.ts` exports.
 *
 * Both are read from the source text. Help must never execute the script: an
 * agent that asks how to call a trick has not decided to run it.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../shared/error-guards.js";

export interface TrickInfo {
  name: string;
  description: string;
  /** Empty when the trick declares none. */
  usage: string;
  entryPoint: string;
}

/**
 * Whether `relPath` (box-relative, `/`-separated) is a trick's entry point:
 * `<tricksRelDir>/scripts/<name>/index.ts`, the only place `bbx trick` looks.
 */
export function isTrickEntryPoint(relPath: string, tricksRelDir: string): boolean {
  const prefix = `${tricksRelDir}/scripts/`;
  if (!relPath.startsWith(prefix)) return false;
  const rest = relPath.slice(prefix.length).split("/");
  return rest.length === 2 && rest[1] === "index.ts";
}

// A top-level `export const <name> = <string literal>` that ends its statement.
// Anchored to the line start, so a `//` comment does not count. An optional
// `: string` annotation and a trailing `//` comment are allowed. The literal
// must end the statement: a `+` or `.` continuing it, on the same line or the
// next, makes the value computed.
const EXPORT_PATTERNS = {
  description: /^export\s+const\s+description\s*(?::\s*string\s*)?=\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1[\t ]*;?[\t ]*(?:\/\/[^\n]*)?$(?!\s*[+.])/ms,
  usage: /^export\s+const\s+usage\s*(?::\s*string\s*)?=\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1[\t ]*;?[\t ]*(?:\/\/[^\n]*)?$(?!\s*[+.])/ms,
} as const;

/**
 * The value of `export const <name> = "<literal>"` in `source`, or "" when
 * absent. Accepts single, double, and backtick quotes; a backtick literal may
 * span lines. A computed value, a concatenation, or a template with `${...}`
 * is not read: the export has to be a plain literal so it can be read without
 * running the file.
 */
export function readTrickExport(source: string, name: keyof typeof EXPORT_PATTERNS): string {
  const match = EXPORT_PATTERNS[name].exec(source);
  const raw = match?.[2] ?? "";
  if (match?.[1] === "`" && raw.includes("${")) return "";
  return raw.replace(/\\n/g, "\n").replace(/\\(["'\\`])/g, "$1").trim();
}

/**
 * The blocking problem with a trick's help text, or null when it has some.
 * `relPath` names the file in the message.
 */
export function trickUsageProblem(source: string, relPath: string): string | null {
  if (readTrickExport(source, "usage") !== "") return null;
  return (
    `${relPath}: the trick declares no help text. Add a plain string literal ` +
    "`export const usage = \"...\"` that lists its arguments and says what it writes. " +
    "`bbx trick` and `bbx trick <name> --help` print it without running the trick."
  );
}

async function readTrickSource(entryPoint: string): Promise<string> {
  try {
    return await fs.readFile(entryPoint, "utf-8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") {
      console.warn(`Could not read trick source, continuing without its description: ${entryPoint}:`, e);
    }
    return "";
  }
}

/** Read one trick's metadata from its entry point. */
export async function readTrickInfo(name: string, entryPoint: string): Promise<TrickInfo> {
  const source = await readTrickSource(entryPoint);
  return {
    name,
    description: readTrickExport(source, "description"),
    usage: readTrickExport(source, "usage"),
    entryPoint,
  };
}

/** Every trick under `<tricksDir>/scripts/`: a directory holding `index.ts`. */
export async function discoverTricks(tricksDir: string): Promise<TrickInfo[]> {
  const scriptsDir = path.join(tricksDir, "scripts");
  let entries: string[];
  try {
    entries = await fs.readdir(scriptsDir);
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") {
      console.warn(`Could not read tricks directory, treating as no tricks: ${scriptsDir}:`, e);
    }
    return [];
  }
  const tricks: TrickInfo[] = [];
  for (const entry of entries) {
    const entryPoint = path.join(scriptsDir, entry, "index.ts");
    try {
      await fs.access(entryPoint);
    } catch (_e) {
      // No index.ts in this directory: not a trick.
      continue;
    }
    tricks.push(await readTrickInfo(entry, entryPoint));
  }
  return tricks.toSorted((a, b) => a.name.localeCompare(b.name));
}

const NO_USAGE_NOTE = "(no help text: add `export const usage = \"...\"` to its index.ts)";

/** A trick's help: name, description, then its usage text or the note that it has none. */
export function formatTrickHelp(trick: TrickInfo): string {
  const head = trick.description === "" ? trick.name : `${trick.name} — ${trick.description}`;
  const body = trick.usage === "" ? NO_USAGE_NOTE : trick.usage;
  return `${head}\n\n${body.split("\n").map((line) => `  ${line}`.trimEnd()).join("\n")}`;
}

/** Whether `arg` asks for help. `-h` counts only as a whole argument. */
export function isHelpArg(arg: string): boolean {
  return arg === "--help" || arg === "-h";
}
