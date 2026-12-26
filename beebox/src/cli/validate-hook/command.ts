/**
 * Hook mode for `bbx validate --hook`: the PostToolUse entry point. Reads the
 * touched file path from a Claude Code hook payload on stdin, validates just
 * that file, and exits. Errors use exit 2 and stderr; warning-only results use
 * PostToolUse JSON context on stdout with exit 0 so the edit stays successful.
 * Pre-commit blocks only on errors. Split out
 * of validate.ts so the interactive command and the hook stay separate files.
 */

import * as path from "node:path";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isRecord } from "../../shared/is-record.js";
import { formatLintResults } from "../../exports/cards.js";
import {
  lintMarkdownFiles,
  formatMarkdownResults,
  isLintableMarkdown,
} from "../validate-markdown.js";
import { requireBoxRoot, findBoxRoot, isCardFile, isViewFile, isViewSourceFile } from "../../lib/paths/core.js";
import { lintViewFile } from "../../webapp/views/compiler/compile.js";
import { lintViewRefs } from "../../core/views/refs.js";
import { lintViewMarkdown } from "../../core/views/markdown-check/core.js";
import { lintCardsDispatch } from "../../core/card-lint/core/lint-cards.js";
import { connectorOwnedEditWarning, isConnectorOwnedMarkdown } from "../../core/connector-owned-markdown.js";
import { thirdPersonWarning } from "../../core/card-lint/third-person.js";
import { lintInstructionFile } from "../../core/instruction-file-lint.js";
import { isAgentInstructionsFile } from "../../core/agent-instruction-files.js";
import { legacyInstructionError } from "../../core/legacy-instruction-lint.js";
import { buildLoadContext } from "../../core/load-context.js";
import { staleContainsWarning } from "../../core/search/contains-state.js";
import { refreshDerivedRules } from "../../core/refresh-derived-rules.js";
import { loadValidationIgnore } from "../../core/validation-ignore.js";
import { checkBoxRoot } from "../../lib/box-root-check.js";
import { findReservedNestedSegment, reservedNestedSegmentMessage } from "../../lib/box-reserved-segments.js";
import { isBoxRootVocabularyName } from "../../shared/box-root-vocabulary.js";
import { recordHookWarning } from "./warning-cache.js";
import { isWithin } from "../../lib/box-containment.js";
import { isTrickEntryPoint, trickUsageProblem } from "../lib/trick-info.js";
import { boxCodePathsRelativeToBoxRoot, getBoxShape } from "../../lib/box-shape.js";

/**
 * The npm-namespace entries `bbx validate --hook` treats as "editing the
 * package surface" (Track C, `plan:one-root-box-layout`) — their
 * first path segment, whether the edit lands on the entry itself or
 * somewhere underneath it (a file inside `node_modules/`, say). A subset of
 * the full closed vocabulary — these specifically get their own feedback
 * (below), independent of whether the root has any strays.
 */
const NPM_NAMESPACE_ENTRIES = new Set(["package.json", "pnpm-lock.yaml", "package-lock.json", "tsconfig.json", "node_modules"]);

/**
 * Root-vocabulary tripwire for the hook. Two independent checks on the
 * edited path's TOP-LEVEL segment (Track C, `plan:one-root-box-layout`):
 *
 *  - Editing anywhere under an npm-namespace entry (`package.json`, a
 *    lockfile, `tsconfig.json`, `node_modules/`) always gets a nudge —
 *    independent of whether the root itself has strays, so this fires even
 *    on an otherwise-clean root.
 *  - Editing anywhere under a top-level segment that ISN'T in the closed
 *    vocabulary at all runs the closed-vocabulary root check (one `readdir`
 *    — cheap). This catches a nested write like `config/stray.json` (which
 *    implicitly creates the stray `config/` root dir) just as well as a
 *    direct root-level write — the edited file need not be AT the root for
 *    the resulting root-level entry to be a stray.
 *
 * Returns `null` — never a "clean" result — when there's nothing to
 * surface, so a clean root falls through to the edited file's own per-type
 * handling (a root-level AGENTS.md edit still gets its usual size lint, say)
 * rather than short-circuiting it.
 */
async function checkPackageSurfaceEdit(fp: string, boxRoot: string): Promise<HookValidationResult | null> {
  const rel = path.relative(boxRoot, fp);
  if (rel === "" || !isWithin(boxRoot, fp)) return null;
  const relativePath = rel.split(path.sep).join("/");
  const reserved = findReservedNestedSegment(relativePath);
  if (reserved !== null) {
    return { feedback: `Reserved name: ${reservedNestedSegmentMessage(relativePath, reserved)}`, hasErrors: true };
  }
  const firstSegment = rel.split(path.sep)[0];
  if (firstSegment === undefined) return null;

  if (NPM_NAMESPACE_ENTRIES.has(firstSegment)) {
    return {
      feedback:
        `Edit touches the box's npm/package surface (${firstSegment}) — make sure this is a ` +
        "deliberate dependency/tooling change, not accidental drift.",
      hasErrors: false,
    };
  }

  if (isBoxRootVocabularyName(firstSegment)) return null;

  const strays = await checkBoxRoot(boxRoot);
  if (strays.length === 0) return null;
  return { feedback: strays.map((s) => `Box root: ${s.message}`).join("\n"), hasErrors: true };
}

/** A file a hook payload says was edited, and the text the edit wrote into it. */
interface HookEdit {
  path: string;
  written: string;
}

/** The text a Write, Edit, or MultiEdit call adds; empty for anything else. */
function writtenText(toolInput: Record<string, unknown>): string {
  if (typeof toolInput["content"] === "string") return toolInput["content"];
  if (typeof toolInput["new_string"] === "string") return toolInput["new_string"];
  if (Array.isArray(toolInput["edits"])) {
    return toolInput["edits"]
      .map((edit) => (isRecord(edit) && typeof edit["new_string"] === "string" ? edit["new_string"] : ""))
      .join("\n");
  }
  return "";
}

/**
 * Extract the edits from either harness's PostToolUse input. Claude's
 * Write/Edit tools provide `file_path`; Codex apply_patch provides the patch
 * text in `command`, whose added lines are the text written.
 */
export function parseHookEdits(parsed: unknown): HookEdit[] {
  if (!isRecord(parsed)) return [];
  const toolInput = parsed["tool_input"];
  if (!isRecord(toolInput)) return [];
  const filePath = toolInput["file_path"];
  const cwd = typeof parsed["cwd"] === "string" ? parsed["cwd"] : undefined;
  const resolvePath = (candidate: string): string =>
    cwd !== undefined && !path.isAbsolute(candidate) ? path.resolve(cwd, candidate) : candidate;
  if (typeof filePath === "string") return [{ path: resolvePath(filePath), written: writtenText(toolInput) }];
  const command = toolInput["command"];
  if (typeof command !== "string") return [];
  const added = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of command.split("\n")) {
    const file = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/.exec(line)?.[1];
    if (file !== undefined) {
      const resolved = resolvePath(file);
      current = added.get(resolved) ?? [];
      added.set(resolved, current);
    } else if (line.startsWith("+")) current?.push(line.slice(1));
  }
  return [...added].map(([file, lines]) => ({ path: file, written: lines.join("\n") }));
}

async function readHookInput(): Promise<{ edits: HookEdit[]; sessionId: string | null }> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    if (Buffer.isBuffer(chunk)) chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (raw === "") return { edits: [], sessionId: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    const sessionId = isRecord(parsed) ? parsed["session_id"] : null;
    return {
      edits: parseHookEdits(parsed),
      sessionId: typeof sessionId === "string" && sessionId.length > 0 && sessionId.length <= 200
        ? sessionId
        : null,
    };
  } catch (_e) {
    // stdin wasn't valid JSON: per this helper's contract the hook just exits 0
    // silently when there's no parseable payload, so the parse error is expected
    // and carries nothing actionable.
    return { edits: [], sessionId: null };
  }
}

export interface HookValidationResult {
  feedback: string | null;
  hasErrors: boolean;
}

const CLEAN_HOOK_VALIDATION: HookValidationResult = { feedback: null, hasErrors: false };

/**
 * A view or a helper under `views/`: compile-check views only; the Markdown
 * check covers both (and the local files they import); ref warnings are for
 * views.
 */
async function validateViewSource(fp: string): Promise<HookValidationResult> {
  const err = isViewFile(fp) ? await lintViewFile(fp) : null;
  if (err !== null) return { feedback: `View compile error for ${fp}:\n${err}`, hasErrors: true };
  const refBoxRoot = await findBoxRoot(path.dirname(fp));
  const markdownErr = await lintViewMarkdown(fp, { root: refBoxRoot ?? path.dirname(fp) });
  if (markdownErr !== null) return { feedback: `View error for ${fp}:\n${markdownErr}`, hasErrors: true };
  if (!isViewFile(fp)) return CLEAN_HOOK_VALIDATION;
  const warnings = refBoxRoot === null ? [] : await lintViewRefs(fp, refBoxRoot);
  return { feedback: warnings.length === 0 ? null : warnings.join("\n"), hasErrors: false };
}

/** The missing-help error for an edited trick entry point; null for any other file. */
async function trickHelpProblem(fp: string, boxRoot: string): Promise<string | null> {
  const relPath = path.relative(boxRoot, fp).split(path.sep).join("/");
  const tricksRelDir = boxCodePathsRelativeToBoxRoot(await getBoxShape(boxRoot)).tricksDir;
  if (!isTrickEntryPoint(relPath, tricksRelDir)) return null;
  return trickUsageProblem(await readFile(fp, "utf-8"), relPath);
}

async function validateHookPathResult(fp: string, { sessionId, written }: { sessionId: string | null; written: string }): Promise<HookValidationResult> {
  if (!existsSync(fp)) return CLEAN_HOOK_VALIDATION;
  if (/tricks\/scripts\/[^/]+\.ts$/.test(fp)) {
    return {
      feedback: "Trick scripts must be in a subdirectory: tricks/scripts/<name>/index.ts, not directly in tricks/scripts/",
      hasErrors: true,
    };
  }
  const surfaceBoxRoot = await findBoxRoot(path.dirname(fp));
  if (surfaceBoxRoot !== null) {
    const trickProblem = await trickHelpProblem(fp, surfaceBoxRoot);
    if (trickProblem !== null) return { feedback: trickProblem, hasErrors: true };
    const surfaceResult = await checkPackageSurfaceEdit(fp, surfaceBoxRoot);
    if (surfaceResult !== null) return surfaceResult;
  }
  if (isAgentInstructionsFile(fp)) {
    const boxRoot = await requireBoxRoot(path.dirname(fp));
    // Checks the name first; only a CLAUDE.md-family write reads the manifest.
    const legacy = await legacyInstructionError(boxRoot, fp);
    if (legacy !== null) return { feedback: legacy, hasErrors: true };
    const warning = await lintInstructionFile(boxRoot, fp);
    if (sessionId !== null) {
      try {
        // Character counts change on each edit, but the warning's advice is
        // the same until the size tier changes.
        const fingerprint = warning?.replace(/\d+ chars \(~\d+ KB\)/, "<size>") ?? null;
        const shouldEmit = await recordHookWarning({
          boxRoot, sessionId, filePath: fp, category: "instruction-file-size", fingerprint,
        });
        if (!shouldEmit) return CLEAN_HOOK_VALIDATION;
      } catch (_error) {
        // A cache failure must never hide validation feedback or fail the edit.
      }
    }
    return { feedback: warning, hasErrors: false };
  }
  if (isViewSourceFile(fp)) return validateViewSource(fp);
  // A two-way-synced card's markdown mirrors an upstream document, and whatever
  // is on disk is pushed back out. It is not linted; the agent is told what it is.
  if (await isConnectorOwnedMarkdown(fp)) return { feedback: connectorOwnedEditWarning(fp), hasErrors: false };
  if (isLintableMarkdown(fp)) {
    const boxRoot = await requireBoxRoot(path.dirname(fp));
    if ((await loadValidationIgnore(boxRoot)).isIgnored(fp)) return CLEAN_HOOK_VALIDATION;
    const summary = await lintMarkdownFiles([fp], { boxRoot });
    return {
      feedback: summary.totalErrors === 0 ? null : formatMarkdownResults(summary),
      hasErrors: summary.totalErrors > 0,
    };
  }
  if (!isCardFile(fp)) return CLEAN_HOOK_VALIDATION;
  const boxRoot = await requireBoxRoot(path.dirname(fp));
  if ((await loadValidationIgnore(boxRoot)).isIgnored(fp)) return CLEAN_HOOK_VALIDATION;
  const ctx = await buildLoadContext(boxRoot);
  const summary = await lintCardsDispatch([fp], { boxRoot, ctx });
  await refreshDerivedRules(boxRoot, fp);
  const stale = await staleContainsWarning(boxRoot, {
    relPath: path.relative(boxRoot, fp),
    ctx,
  });
  const parts: string[] = [];
  if (summary.totalErrors > 0 || summary.totalWarnings > 0) {
    parts.push(formatLintResults(summary));
  }
  if (stale !== null) parts.push(stale);
  const voice = thirdPersonWarning({ boxRoot, filePath: fp, written });
  if (voice !== null) parts.push(voice);
  return { feedback: parts.length === 0 ? null : parts.join("\n"), hasErrors: summary.totalErrors > 0 };
}

/**
 * Validate paths reported by a harness, preserving warnings versus errors.
 * `written` maps a path to the text the edit wrote, for a harness that reports it.
 */
export async function validateHookPathsResult(
  paths: string[],
  opts?: { sessionId?: string | null; written?: ReadonlyMap<string, string> },
): Promise<HookValidationResult> {
  const feedback: string[] = [];
  let hasErrors = false;
  for (const fp of new Set(paths)) {
    const result = await validateHookPathResult(fp, { sessionId: opts?.sessionId ?? null, written: opts?.written?.get(fp) ?? "" });
    if (result.feedback !== null) {
      feedback.push(result.feedback);
      hasErrors ||= result.hasErrors;
    }
  }
  return { feedback: feedback.length === 0 ? null : feedback.join("\n"), hasErrors };
}

/**
 * Hook mode: read the touched file path from stdin, validate it, and exit.
 * Clean paths exit 0 silently, warning-only paths exit 0 with model-visible
 * PostToolUse context, and errors exit 2 with stderr. This always exits.
 */
export async function runHookMode(): Promise<never> {
  const { edits, sessionId } = await readHookInput();
  const written = new Map(edits.map((edit) => [edit.path, edit.written]));
  const { feedback, hasErrors } = await validateHookPathsResult([...written.keys()], { sessionId, written });
  if (feedback !== null && hasErrors) {
    process.stderr.write(`${feedback}\n`);
    process.exit(2);
  }
  if (feedback !== null) {
    process.stdout.write(`${JSON.stringify({
      hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: feedback },
    })}\n`);
  }
  process.exit(0);
}
