import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { CliError } from "../errors.js";
import { COMMANDS } from "../help.js";

const PACKAGE = resolve(import.meta.dirname, "../../..");
const INSTALLED = "node_modules/@ianb/dapple";
const LINKS = [".claude/skills/dapple", ".agents/skills/dapple"];
const READERS = "Claude Code reads .claude/skills/dapple and follows the symlink. Codex and Antigravity read .agents/skills/dapple. Whether Codex and Antigravity follow symlinks is unverified.";
const COPY_NOTE = "A copy will not update with the package.";

// Prefer the public dependency path even when pnpm resolves the CLI into .pnpm.
function packagePath(project: string): string {
  const installed = join(project, INSTALLED);
  if (existsSync(installed) && realpathSync(installed) === PACKAGE) return INSTALLED;
  const path = relative(project, PACKAGE);
  return path === "" ? "." : path.split(sep).includes("node_modules") ? path : PACKAGE;
}

function appendParagraph(project: string, paragraph: string): string {
  const file = join(project, "AGENTS.md");
  const exists = existsSync(file);
  const old = exists ? readFileSync(file, "utf8") : "";
  if (old.includes(paragraph)) return "AGENTS.md already contains the dapple paragraph.";
  const gap = old === "" || old.endsWith("\n\n") ? "" : old.endsWith("\n") ? "\n" : "\n\n";
  appendFileSync(file, gap + paragraph + "\n");
  if (!exists && existsSync(join(project, "CLAUDE.md"))) return "Created AGENTS.md with the dapple paragraph. Left the existing CLAUDE.md unchanged.";
  return "Added the dapple paragraph to AGENTS.md.";
}

function installSkill(project: string, { skill, copy }: { skill: string; copy: boolean }): string {
  // Check both destinations first. Only replace our own link when switching to a copy.
  const source = resolve(project, skill);
  const plans = LINKS.map((path) => {
    const link = join(project, path);
    const dir = dirname(link);
    const current = lstatSync(link, { throwIfNoEntry: false });
    if (current && !(current.isSymbolicLink() && resolve(dir, readlinkSync(link)) === source)) {
      throw new CliError({ detail: "Refusing to overwrite " + path + ". It is not the dapple skill link." });
    }
    return { path, link, dir, current };
  });
  return plans.map(({ path, link, dir, current }) => {
    mkdirSync(dir, { recursive: true });
    if (copy) {
      if (current) unlinkSync(link);
      cpSync(source, link, { recursive: true, force: false, errorOnExist: true });
      return "Copied the dapple skill to " + path + ".";
    }
    if (current) return path + " already links to the dapple skill.";
    const target = relative(dir, source);
    symlinkSync(target, link, "dir");
    return "Linked " + path + " to " + target + ".";
  }).join("\n");
}

/** Use the nearest lockfile, including a workspace root above this package. */
function projectCommand(project: string): string {
  for (let dir = project; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-lock.yaml"))) return "pnpm dapple";
    if (existsSync(join(dir, "yarn.lock"))) return "yarn dapple";
    if (existsSync(join(dir, "bun.lock")) || existsSync(join(dir, "bun.lockb"))) return "bun run dapple";
    if (existsSync(join(dir, "package-lock.json")) || existsSync(join(dir, "npm-shrinkwrap.json")) || dirname(dir) === dir) return "npx dapple";
  }
}

/** With no arguments this only prints instructions, including the exact paragraph --apply agents uses. */
export function agentSetup(args: string[], cwd?: string): string {
  const project = cwd ?? process.cwd();
  const { values } = parseArgs({ args, options: { apply: { type: "string" }, copy: { type: "boolean" } } });
  const root = packagePath(project);
  const skill = join(root, "for-agents/skill/dapple");
  const command = root === "." ? "pnpm cli" : projectCommand(project);
  const paragraph = readFileSync(join(PACKAGE, "for-agents/AGENTS-snippet.md"), "utf8").trim()
    .replaceAll(INSTALLED + "/", () => root === "." ? "" : root + "/")
    .replaceAll("npx dapple", command);
  const fallback = `If a tool does not follow symlinks, copy the folder with ${command} agent-setup --apply skill --copy. ${COPY_NOTE}`;
  if (values.apply === "skill") {
    return [installSkill(project, { skill, copy: values.copy === true }), READERS, values.copy ? COPY_NOTE : fallback].join("\n");
  }
  if (values.copy) throw new CliError({ detail: "--copy requires --apply skill" });
  if (values.apply === "agents") return appendParagraph(project, paragraph);
  if (values.apply !== undefined) throw new CliError({ detail: "usage: " + COMMANDS["agent-setup"].usage });

  return `Help future agents in this project find ${join(root, "docs/start.md")} to
write a figure, refresh its manifest, replay a moment and embed it.

1. Paste this paragraph into the project's AGENTS.md or CLAUDE.md.
   This always-loaded route is the measured default. To use AGENTS.md,
   run ${command} agent-setup --apply agents.

${paragraph}

2. Link the skill at ${join(skill, "SKILL.md")}.
   ${READERS}
   Run ${command} agent-setup --apply skill or use these commands.

${LINKS.map((path) => {
    const dir = dirname(path);
    const target = relative(join(project, dir), resolve(project, skill));
    return `   mkdir -p ${dir}\n   ln -s '${target.replaceAll("'", "'\\''")}' ${path}`;
  }).join("\n")}

   ${fallback}

3. Install the Claude Code plugin for this project.

   claude plugin marketplace add ianb/dapple
   claude plugin install dapple@dapple --scope project

4. Use any other technique that gives future agents the same pointer.

Choose 1 for guidance on every task, 2 for drawing tasks, or both.
Choose 3 if the project manages skills through plugins.
Check with a fresh agent. Ask which docs to read before drawing.
Its answer should include ${join(root, "docs/start.md")}.`;
}
