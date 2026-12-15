import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tmpDir } from "../../helpers.js";

test("cli svg exports init and replays moments with text metrics and no GPU module", () => {
  const dir = tmpDir();
  const file = join(dir, "out.svg");
  const guard = join(dir, "guard.mjs");
  writeFileSync(guard, `import { registerHooks } from 'node:module';
    registerHooks({resolve(s, c, next) { if (s === 'webgpu') throw Error("GPU import"); return next(s,c) }});`);
  writeFileSync(join(dir, "figure.ts"), `export const accepts = {time:"always"};
    export const init = u => u.textWidth("hello", {fontSize:14}) > 0 ? 0 : -1;
    export const update = m => m + 1;
    export const draw = (d, m) => d.text("value " + m, {x:5,y:5}, {name:"A & B"});`);
  writeFileSync(join(dir, "dapple.json"), JSON.stringify({ title: "A & B", description: "x < y", moments: { later: { at: 2 } } }));
  const run = (args: string[]) => spawnSync(process.execPath, [
    "--import", guard, "--import", "tsx", "src/headless/cli/main.ts", "svg", dir, "--out", file, "--no-typecheck", ...args,
  ], { encoding: "utf8" });
  const first = run([]);
  assert.equal(first.status, 0, first.stderr);
  const xml = readFileSync(file, "utf8");
  assert.match(xml, /<svg [^>]*role="img"[^>]*>\s*<title>A &amp; B<\/title>\s*<desc>x &lt; y<\/desc>/u);
  assert.match(xml, /<text [^>]*aria-label="A &amp; B".*value 0<\/tspan>/u);
  const next = run(["--moment", "later"]);
  assert.equal(next.status, 0, next.stderr);
  const later = readFileSync(file, "utf8");
  assert.match(later, /value 3<\/tspan>/u);
  assert.equal(run(["--moment", "absent"]).status, 1);
  assert.equal(readFileSync(file, "utf8"), later);
});
