import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { COMMANDS, helpRequest, isCommand } from "../../src/headless/help.js";

const ROOT = resolve(import.meta.dirname, "../..");
/** `node --import tsx <file> ...args` from the package root: its exit code and output. */
async function node(file: string, args: readonly string[]): Promise<{ code: number; out: string }> {
  const child = spawn("node", ["--import", "tsx", file, ...args], { cwd: ROOT, timeout: 60_000 });
  let out = "";
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (out += chunk.toString()));
  const code = await new Promise<number>((done) => child.on("close", (c) => done(c ?? 1)));
  return { code, out };
}

test("every cli command answers --help with its usage, and exits 0", async () => {
  const names = Object.keys(COMMANDS).filter((n) => isCommand(n));
  const results = await Promise.all(names.map(async (name) => ({ name, ...(await node("src/headless/cli/main.ts", [name, "--help"])) })));
  for (const { name, code, out } of results) {
    assert.equal(code, 0, `cli ${name} --help exited ${String(code)}:\n${out}`);
    assert.ok(out.startsWith(`usage: pnpm cli ${name} `), `cli ${name} --help printed:\n${out}`);
  }
});

test("cli with no command, help, or -h lists every command", () => {
  for (const argv of [[], ["--help"], ["-h"], ["help"], ["help", "nonsense"]]) {
    const text = helpRequest(argv) ?? "";
    const listed = new Set(text.split("\n").map((line) => /^ {2}(\S+)/u.exec(line)?.[1]));
    for (const name of Object.keys(COMMANDS)) assert.ok(listed.has(name), `${JSON.stringify(argv)} lists ${name}`);
  }
  assert.match(helpRequest(["run", "--help"]) ?? "", /--ticks <N> +runs ticks 0 through N−1/u);
  assert.equal(helpRequest(["run", "a-tea.ts"]), undefined, "no help asked: the command runs");
});

test("help routes authors to the figure index and inspection guides", () => {
  assert.ok(helpRequest(["--help"])?.endsWith("(installed: node_modules/@ianb/dapple/docs/start.md)."));
  for (const name of Object.keys(COMMANDS)) {
    const closing = helpRequest([name, "--help"])?.split("\n").at(-1) ?? "";
    const [, file, anchor] = /^See ([^#]+)#([a-z-]+)/u.exec(closing) ?? [];
    assert.ok(file && anchor, closing);
    const headings = readFileSync(join(ROOT, file), "utf8").split("\n").filter(l => l.startsWith("#")).map(l => l.replace(/^#+ /u, "").toLowerCase().replaceAll(" ", "-"));
    assert.ok(headings.includes(anchor), closing);
  }
  for (const command of ["perf", "sheet", "animate"]) assert.match(helpRequest([command, "--help"]) ?? "", /docs\/[a-z-]+\.md#/u);
  for (const [flag, line] of COMMANDS.run.options) {
    if (["--timing", "--hits", "--detail", "--scene [first]"].includes(flag)) assert.ok(line.includes("docs/"), flag);
  }
});

test("main.ts dispatches exactly the commands the help table names", () => {
  const source = readFileSync(join(ROOT, "src/headless/cli/main.ts"), "utf8");
  const dispatched = new Set([...source.matchAll(/(?:command|process\.argv\[2\]) [!=]== "([a-z-]+)"/gu)].map((m) => m[1]));
  for (const name of dispatched) assert.ok(isCommand(name), `main.ts handles "${String(name)}", which has no help`);
  for (const name of Object.keys(COMMANDS)) assert.ok(dispatched.has(name), `the help table names "${name}", which main.ts does not handle`);
});

test("every package script that runs a TypeScript file answers --help, and exits 0", async () => {
  const pkg: unknown = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const scripts = typeof pkg === "object" && pkg !== null && "scripts" in pkg && typeof pkg.scripts === "object" && pkg.scripts !== null ? Object.values(pkg.scripts) : [];
  const files = new Set(scripts.flatMap((s) => (typeof s === "string" ? [...s.matchAll(/node --import tsx (\S+\.ts)/gu)].map((m) => m[1] ?? "") : [])));
  // A page piece's build script, which the site build runs (upstream checkouts only).
  for (const page of ["gallery/call-of-cthulhu/page.ts"]) files.add(page);
  // The Bee Box copy leaves out site/ and gallery/: their scripts are checked upstream.
  const present = [...files].filter((f) => f !== "" && existsSync(join(ROOT, f)));
  assert.ok(present.includes("src/headless/cli/main.ts"), "the cli is among the scripts");
  const results = await Promise.all(present.map(async (file) => ({ file, ...(await node(file, ["--help"])) })));
  for (const { file, code, out } of results) {
    assert.equal(code, 0, `${file} --help exited ${String(code)}:\n${out}`);
    assert.match(out, /^usage: /u, `${file} --help`);
  }
});

test("installed help names dapple and flags the live page's viewport limits", async () => {
  const { out, code } = await node("bin/dapple.js", ["page", "--help"]);
  assert.equal(code, 0, out);
  assert.match(out, /^usage: dapple page .*\n\n.*taller than the viewport.*mountFigure/u);
  assert.match(helpRequest([]) ?? "", /^usage: dapple <command>/u);
});
