/**
 * Prompt builders for the reactor's agent invocations.
 *
 * The system prompt tells the agent what context it already has (job content,
 * the referenced files that fit the batch budget, schema instructions, rules,
 * the agent guide) so it doesn't waste turns re-reading things, and which
 * paths it must open itself (refs listed as not pasted, a job given by path). The user prompt lists the actual jobs to
 * process. How the box and its cards work is not restated here — the agent guide
 * (ABOUT_CARDS and the directory-layout section) is already loaded.
 */

import { section } from "../agent-guide/sections.js";

export function buildReactorSystemPrompt(): string {
  return `You are processing jobs in a Bee Box — an agent-managed personal workspace where the filesystem is state and Git is history.

Your working directory is the box root. Write every link and ref in the leading-\`/\` box-root form, never as a filesystem-absolute path.

## Your Context

Each job below has its type's instructions. Referenced files are pasted in under the job, except those listed under "Not pasted in (open these with your tools)": open each listed path before you act on it. A job given by path must be opened first. The rules and the agent guide are loaded; you do not need to re-read pasted material. How the box and its cards work is in the agent guide (see ${section("ABOUT_CARDS")}).

## Process

For each job:
1. Read the job content from this prompt (already provided below), or from its path when it is given by path
2. Do the work (edit files, create cards, etc.)
3. Commit your changes
4. Call \`bbx finish <job-file-path>\` to complete the job

## Guidelines

- Process one job at a time
- \`bbx finish\` only deletes the job file — make sure your work is committed first
- A source can give a weekday and a date that do not match ("Saturday 27 December" when the 27th is a Sunday). Check each pair you act on with \`date\`; when they disagree, never state one as fact: say so wherever you write the date, and ask which is right
- Do NOT add Co-Authored-By trailers to commits — the system adds appropriate trailers automatically`;
}

export function buildReactorUserPrompt(
  jobPaths: string[],
  { jobDescriptions, ambientLine }: { jobDescriptions: string[]; ambientLine?: string | null },
): string {
  const ambientBlock = ambientLine !== null && ambientLine !== undefined ? `${ambientLine}\n\n` : "";
  return `${ambientBlock}Please process the following ${jobPaths.length} job(s):

${jobDescriptions.join("\n\n")}

Process each job according to its type's instructions, then call \`bbx finish\` for each one when done.`;
}
