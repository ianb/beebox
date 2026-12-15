// A light knowledge audit: node audit.mjs <dapple checkout> <model> <entry: agents|skill> [filter] → reports/<stamp>.json
// A fresh agent in a project that depends on dapple, told about it only by the suggested AGENTS.md paragraph
// or the skill (for-agents/), with read-only tools; we record what it read.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";
const [repo, model, entry, filter] = process.argv.slice(2);
if (entry !== "agents" && entry !== "skill") throw new Error("usage: audit.mjs <dapple checkout> <model> <agents|skill> [filter]");
const here = import.meta.dirname, audits = JSON.parse(readFileSync(join(here, "audits.json"), "utf8")).filter((a) => !filter || a.id.includes(filter) || a.level === filter);
// The project lives outside this checkout, in a stable place under the home directory: placed inside a
// scratch worktree under a temp path, Claude Code did not treat its CLAUDE.md as loaded and agents went
// searching (70 reads against 30). Reports stay beside this file.
const proj = join(homedir(), ".cache", "dapple-knowledge-audit", "project"); rmSync(proj, { recursive: true, force: true }); mkdirSync(join(proj, "node_modules/@ianb"), { recursive: true });
// Install as a package would be: the files package.json ships (not sounds), copied, so nothing outside the project is readable.
const pkg = join(proj, "node_modules/@ianb/dapple"), shipped = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).files.filter((f) => f !== "sounds");
for (const f of [...shipped, "package.json"]) cpSync(join(repo, f), join(pkg, f), { recursive: true });
if (entry === "agents") for (const f of ["AGENTS.md", "CLAUDE.md"]) writeFileSync(join(proj, f), `# Notes for agents\n\n${readFileSync(join(repo, "for-agents/AGENTS-snippet.md"), "utf8")}`);
else cpSync(join(repo, "for-agents/skill"), join(proj, ".claude/skills"), { recursive: true });
writeFileSync(join(proj, "package.json"), JSON.stringify({ name: "audit-project", private: true, type: "module", dependencies: { "@ianb/dapple": "*" } }, null, 2));
const BRIEF = "You are in a project directory. You may only read files (no writing, no running commands). Before each file read or search write a line `Looking for: <what you need>`. Answer the question at the end.";
const one = (a) => new Promise((res) => {
  const c = spawn("claude", ["-p", "--model", model, "--output-format", "stream-json", "--verbose", "--allowedTools", "Read", "Grep", "Glob", "Skill"], { cwd: proj });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.on("close", () => {
    const reads = [], looking = []; let answer = "", turns = 0;
    for (const line of out.split("\n")) { let j; try { j = JSON.parse(line); } catch { continue; }
      if (j.type === "assistant") for (const b of j.message?.content ?? []) { if (b.type === "tool_use") { turns++; reads.push(`${b.name} ${String(b.input?.file_path ?? b.input?.pattern ?? b.input?.skill ?? "").replace(pkg, "<dapple>").replace(proj, ".")}`); } if (b.type === "text") for (const m of b.text.matchAll(/Looking for: (.*)/g)) looking.push(m[1]); }
      if (j.type === "result") answer = j.result ?? ""; }
    res({ answer, reads, looking, turns }); });
  c.stdin.end(`${BRIEF}\n\n${a.prompt}`);
});
const results = [];
let next = 0;
await Promise.all(Array.from({ length: 3 }, async () => { while (next < audits.length) { const a = audits[next++]; const r = await one(a);
  const missing = (a.expect ?? []).filter((e) => !new RegExp(e, "i").test(r.answer)), bad = (a.forbid ?? []).filter((e) => new RegExp(e, "i").test(r.answer));
  let typecheck; if (a.typecheck) { const code = r.answer.match(/```(?:ts|typescript)?\n([\s\S]*?)```/)?.[1] ?? ""; const f = join(here, "figure.ts"); writeFileSync(f, code);
    const t = spawnSync("node", ["--import", "tsx", "-e", `import("${repo}/src/headless/sketch-types.ts").then(async m => { const e = await m.checkSketchTypes(["${f}"]); console.log(JSON.stringify(e.map(x => x.message).slice(0, 5))); })`], { cwd: repo, encoding: "utf8" }); typecheck = t.stdout.trim() || t.stderr.slice(0, 300); }
  const pass = missing.length === 0 && bad.length === 0 && (typecheck === undefined || typecheck === "[]");
  results.push({ id: a.id, level: a.level, pass, missing, bad, typecheck, reads: r.reads, looking: r.looking, answer: r.answer.slice(0, 600) });
  console.log(`${pass ? "PASS" : "FAIL"} ${a.id.padEnd(14)} reads=${r.reads.length} ${missing.length ? "missing " + missing.join(",") : ""} ${bad.length ? "forbidden " + bad.join(",") : ""} ${typecheck && typecheck !== "[]" ? "types " + typecheck.slice(0, 120) : ""}`); } }));
mkdirSync(join(here, "reports"), { recursive: true }); const f = join(here, "reports", `${new Date().toISOString().replace(/[:.]/g, "-")}-${model}-${entry}.json`); writeFileSync(f, JSON.stringify(results, null, 2)); console.log(`${results.filter((r) => r.pass).length}/${results.length} pass → ${f}`);
