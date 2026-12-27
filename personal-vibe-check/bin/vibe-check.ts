#!/usr/bin/env node

import { execFileSync, execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Narrow an unknown value to a plain object we can safely index. Used instead
 * of an `as` cast when reading fields out of `JSON.parse` output.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * An error thrown by `execSync` or `execFileSync` carries the child process's captured
 * stdout/stderr as extra (optional, untyped-by-Error) properties. We only
 * know it's an `Error` for certain, so read the rest defensively.
 */
function getExecOutput(error: unknown): { stdout: string; stderr: string } {
  if (!isRecord(error)) return { stdout: "", stderr: "" };
  const stdout = error.stdout;
  const stderr = error.stderr;
  return {
    stdout: typeof stdout === "string" || Buffer.isBuffer(stdout) ? stdout.toString().trim() : "",
    stderr: typeof stderr === "string" || Buffer.isBuffer(stderr) ? stderr.toString().trim() : "",
  };
}

/** The longest one package's eslint may run. A type-aware run on one file takes about 10 seconds. */
const LINT_TIMEOUT_MS = 60_000;

const args = process.argv.slice(2);

// vibe-check lint --hook: PostToolUse hook mode, for Claude Code and Codex.
// Reads JSON from stdin, runs eslint on the edited files, and reports what it
// finds as context for the model.
if (args[0] === "lint" && args.includes("--hook")) {
  await runLintHook();
} else {
  runFullCheck();
}

async function runLintHook() {
  // Read JSON from stdin
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    }
  }
  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString());
  } catch (_e) {
    // Not valid JSON — nothing to lint
    process.exit(0);
  }

  // Deleted and moved-away files are gone by now; there is nothing to lint.
  const files = editedFiles(input).filter((file) => /\.tsx?$/.test(file) && existsSync(file));
  const byPackage = new Map<string, string[]>();
  for (const file of files) {
    const root = packageRoot(file);
    if (root !== null) byPackage.set(root, [...(byPackage.get(root) ?? []), file]);
  }

  const reports: string[] = [];
  for (const [root, packageFiles] of byPackage) {
    const report = lintFiles(root, packageFiles);
    if (report !== null) reports.push(report);
  }
  if (reports.length === 0) return;
  // JSON on stdout with exit 0, so the edit is not reverted. Lint is enforced
  // at pre-commit time.
  const hookOutput = JSON.stringify({
    hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: reports.join("\n") },
  });
  process.stdout.write(hookOutput + "\n");
}

/**
 * The files an edit touched. Claude Code's Edit and Write name one in
 * `file_path`; Codex's `apply_patch` sends the patch text in `command`, which
 * can name several, relative to `cwd`.
 */
function editedFiles(input: unknown): string[] {
  const toolInput = isRecord(input) ? input.tool_input : undefined;
  if (!isRecord(input) || !isRecord(toolInput)) return [];
  const cwd = typeof input.cwd === "string" ? input.cwd : process.cwd();
  if (typeof toolInput.file_path === "string" && toolInput.file_path !== "") {
    return [resolve(cwd, toolInput.file_path)];
  }
  if (typeof toolInput.command !== "string") return [];
  const named = toolInput.command.matchAll(/^\*\*\* (?:(?:Add|Update) File|Move to): (.+)$/gm);
  return [...new Set([...named].map((match) => resolve(cwd, (match[1] ?? "").trim())))];
}

/** The nearest directory above `file` with a package.json (the subproject root). */
function packageRoot(file: string): string | null {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(`${dir}/package.json`)) return dir;
  }
  return null;
}

/** A report of eslint's output for the files, or of why it did not run; null when they are clean. */
function lintFiles(root: string, files: string[]): string | null {
  try {
    execFileSync("npx", ["eslint", "--no-warn-ignored", ...files], { cwd: root, stdio: ["pipe", "pipe", "pipe"], timeout: LINT_TIMEOUT_MS });
    return null;
  } catch (e) {
    const { stdout, stderr } = getExecOutput(e);
    const output = [stdout, stderr].filter(Boolean).join("\n");
    // A `code` means the run itself failed (npx missing, or the timeout), so any output is partial.
    const ran = !(isRecord(e) && typeof e.code === "string");
    if (ran && output !== "") return `Lint errors in ${files.join(", ")} (edit was saved, fix before committing):\n${output}`;
    const reason = e instanceof Error ? e.message : String(e);
    return [`Lint did not complete for ${files.join(", ")} (edit was saved): ${reason}`, output].filter(Boolean).join("\n");
  }
}

interface Step {
  name: string;
  cmd: string;
  condition?: () => boolean;
}

function runFullCheck() {
  const steps: Step[] = [
    {
      name: "TypeScript",
      cmd: "npx tsc --noEmit",
    },
    {
      name: "ESLint",
      cmd: "npx eslint src/",
    },
    {
      name: "oxlint",
      cmd: "npx oxlint -A no-unused-vars",
    },
    {
      name: "knip",
      cmd: "npx knip",
      condition: () => existsSync("knip.json"),
    },
    {
      name: "Circular deps",
      cmd: "npx oxlint -c .oxlint-cycles.json src/",
      condition: () => existsSync(".oxlint-cycles.json"),
    },
    {
      // A project set up by an earlier vibe-init, before `vibe-init` reran
      // and wrote .oxlint-cycles.json.
      name: "Circular deps (madge)",
      cmd: "npx madge --circular --extensions ts,tsx src/",
      condition: () => existsSync(".madgerc") && !existsSync(".oxlint-cycles.json"),
    },
  ];

  let failed = false;

  for (const step of steps) {
    if (step.condition && !step.condition()) {
      console.log(`\n⏭  ${step.name} — skipped (no config found)`);
      continue;
    }

    console.log(`\n▶  ${step.name}`);
    console.log("─".repeat(40));

    try {
      execSync(step.cmd, { stdio: "inherit" });
      console.log(`✓  ${step.name} passed`);
    } catch (_e) {
      console.error(`✗  ${step.name} failed`);
      failed = true;
      break;
    }
  }

  console.log("");
  if (failed) {
    console.error("vibe-check: FAILED");
    process.exit(1);
  } else {
    console.log("vibe-check: ALL PASSED");
  }
}
