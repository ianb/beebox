import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { agentSetup } from "../../../src/headless/cli/agent-setup.js";
import { tmpDir } from "../../helpers.js";

const root = resolve(import.meta.dirname, "../../..");

const locations = [".claude/skills/dapple", ".agents/skills/dapple"];

function installed(): string {
  const project = tmpDir();
  const scope = join(project, "node_modules/@ianb");
  mkdirSync(scope, { recursive: true });
  symlinkSync(root, join(scope, "dapple"));
  // The command named in the output comes from the nearest lockfile, searched upward. One here keeps a
  // lockfile left in the temp directory's parents from deciding it.
  writeFileSync(join(project, "package-lock.json"), "{}");
  return project;
}

test("agent-setup prints the installed paragraph without writing, then appends it once", () => {
  const project = installed();
  const file = join(project, "AGENTS.md");
  const paragraph = readFileSync(join(root, "for-agents/AGENTS-snippet.md"), "utf8");
  const output = agentSetup([], project);
  assert.ok(output.includes(paragraph));
  assert.ok(output.includes("ln -s '../../node_modules/@ianb/dapple/for-agents/skill/dapple' .claude/skills/dapple"));
  assert.ok(output.includes("ln -s '../../node_modules/@ianb/dapple/for-agents/skill/dapple' .agents/skills/dapple"));
  assert.match(output, /Claude Code reads \.claude.*Codex and Antigravity read \.agents.*unverified/u);
  assert.match(output, /--apply skill --copy.*will not update with the package/u);
  assert.throws(() => agentSetup(["--copy"], project), /requires --apply skill/u);
  assert.throws(() => agentSetup(["--apply", "agents", "--copy"], project), /requires --apply skill/u);
  assert.ok(!existsSync(file) && !existsSync(join(project, ".claude")) && !existsSync(join(project, ".agents")));
  writeFileSync(file, "Keep this.");
  for (let i = 0; i < 2; i++) agentSetup(["--apply", "agents"], project);
  assert.equal(readFileSync(file, "utf8"), "Keep this.\n\n" + paragraph);
  assert.throws(() => agentSetup(["--apply", "both"], project), /usage/u);
});

test("agent-setup creates AGENTS.md and tells the agent when only CLAUDE.md existed", () => {
  const project = tmpDir();
  const claude = join(project, "CLAUDE.md");
  writeFileSync(claude, "Keep this.");
  assert.match(agentSetup(["--apply", "agents"], project), /Created AGENTS.md.*CLAUDE.md unchanged/u);
  assert.equal(readFileSync(claude, "utf8"), "Keep this.");
  assert.ok(readFileSync(join(project, "AGENTS.md"), "utf8").includes(join(root, "docs/start.md")));
});

test("the applied skill and plugin point to the same skill, even on a second apply", () => {
  const project = installed();
  const source = join(root, "for-agents/skill/dapple/SKILL.md");
  for (let i = 0; i < 2; i++) agentSetup(["--apply", "skill"], project);
  for (const path of locations) assert.equal(realpathSync(join(project, path, "SKILL.md")), source);
  assert.equal(realpathSync(join(root, "for-agents/skills/dapple/SKILL.md")), source);
});

test("agent-setup copies both skill folders from scratch or over its own links", () => {
  const source = readFileSync(join(root, "for-agents/skill/dapple/SKILL.md"), "utf8");
  for (const linked of [false, true]) {
    const project = installed();
    if (linked) assert.match(agentSetup(["--apply", "skill"], project), /unverified/u);
    const copy = (): string => agentSetup(["--apply", "skill", "--copy"], project);
    assert.match(copy(), /will not update with the package/u);
    for (const path of locations) {
      const dir = join(project, path);
      assert.ok(lstatSync(dir).isDirectory());
      assert.equal(readFileSync(join(dir, "SKILL.md"), "utf8"), source);
    }
    writeFileSync(join(project, ".agents/skills/dapple/SKILL.md"), "mine");
    assert.throws(copy, /Refusing to overwrite/u);
    assert.equal(readFileSync(join(project, ".agents/skills/dapple/SKILL.md"), "utf8"), "mine");
  }
});

test("agent-setup refuses a different skill or a dangling link", () => {
  for (const symlink of [false, true]) {
    const project = installed();
    const dir = join(project, ".agents/skills");
    mkdirSync(dir, { recursive: true });
    const link = join(dir, "dapple");
    if (symlink) symlinkSync("missing", link);
    else writeFileSync(link, "mine");
    assert.throws(() => agentSetup(["--apply", "skill"], project), /Refusing to overwrite/u);
    assert.throws(() => agentSetup(["--apply", "skill", "--copy"], project), /Refusing to overwrite/u);
    assert.ok(!existsSync(join(project, ".claude")));
    if (!symlink) assert.equal(readFileSync(link, "utf8"), "mine");
  }
});

test("agent-setup chooses the project runner for the paragraph and setup instructions", () => {
  for (const [lock, command] of [["package-lock.json", "npx dapple"], ["pnpm-lock.yaml", "pnpm dapple"], ["yarn.lock", "yarn dapple"], ["bun.lock", "bun run dapple"]] as const) {
    const project = installed();
    writeFileSync(join(project, lock), "");
    const output = agentSetup([], project);
    for (const arg of ["--help", "manifest", "run", "agent-setup --apply skill"]) assert.ok(output.includes(command + " " + arg), output);
    agentSetup(["--apply", "agents"], project);
    assert.ok(readFileSync(join(project, "AGENTS.md"), "utf8").includes(command + " manifest"));
  }
});
