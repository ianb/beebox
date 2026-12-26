/**
 * The box's root instruction file as text for Claude's system prompt.
 *
 * Claude Code would load the file itself, but it puts it in the first user
 * message, after the last point it marks for the prompt cache. Every new chat
 * and job then paid to write the agent guide again. In the system prompt the
 * same text is read from the cache by every session that shares the prompt.
 * From a landmark directory Claude Code also leaves the file's `@` includes
 * unexpanded (`issues/closed/bugs/2026-10-09-landmark-chats-exclude-box-root-instructions.md`).
 *
 * `boxSessionSettings` takes the result: it stops the harness from loading the
 * same file a second time, and gives the text to subagents, which do not see
 * their parent's system prompt.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "../../shared/error-guards.js";
import { expandInstructionIncludes, UnsafeAgentContextIncludeError, withoutIncludeLines } from "../agent-context-includes.js";
import { instructionFilePath } from "../agent-instruction-files.js";

const FRAME = `# This box's instructions

What follows is the box's root instruction file and the files it includes. Follow it exactly; it overrides your defaults. An instruction file in a folder below the root applies to work in that folder, and wins there.`;

async function readOrEmpty(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return "";
    throw error;
  }
}

/**
 * The framed text, or null when the harness must load the file itself: there
 * is nothing in it, or an include escapes the box (the harness then skips that
 * include and loads the rest).
 */
export async function loadBoxInstructions(boxRoot: string): Promise<string | null> {
  const name = await instructionFilePath(boxRoot, "");
  const instructionPath = join(boxRoot, name);
  const own = withoutIncludeLines(await readOrEmpty(instructionPath));
  try {
    const included = await expandInstructionIncludes({ instructionPath, boxRoot });
    const parts = [own === "" ? "" : `<!-- ${name} -->\n${own}`, included].filter((part) => part !== "");
    return parts.length === 0 ? null : [FRAME, ...parts].join("\n\n");
  } catch (error) {
    if (!(error instanceof UnsafeAgentContextIncludeError)) throw error;
    console.warn(`[agent] ${name} is left for the harness to load: ${error.message} (${error.specifier})`);
    return null;
  }
}
