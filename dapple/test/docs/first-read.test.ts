import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { tmpDir } from "../helpers.js";
import { dappleRoot, read } from "./tea-members.js";

function firstBlock(doc: string, language: string): string {
  const start = "```" + language + "\n";
  const block = doc.split(start)[1]?.split("\n```")[0];
  assert.ok(block, `missing ${language} block`);
  return block + "\n";
}

const pinwheel = read("src/examples/pinwheel/figure.ts");

test("the first figure in start.md is the complete pinwheel source", () => {
  assert.equal(firstBlock(read("docs/start.md"), "ts"), pinwheel);
});

test("the HTML recipe type-checks and bundles against the package exports", async () => {
  const doc = read("docs/embed-html.md");
  const cwd = realpathSync(tmpDir());
  for (const dir of ["figure", "src", "node_modules/@ianb", "node_modules/@webgpu"]) {
    mkdirSync(join(cwd, dir), { recursive: true });
  }
  symlinkSync(dappleRoot, join(cwd, "node_modules/@ianb/dapple"));
  symlinkSync(new URL("node_modules/@webgpu/types", dappleRoot), join(cwd, "node_modules/@webgpu/types"));
  writeFileSync(join(cwd, "figure/figure.ts"), pinwheel);
  writeFileSync(join(cwd, "src/main.ts"), firstBlock(doc, "ts"));
  writeFileSync(join(cwd, "tsconfig.json"), firstBlock(doc, "json"));

  const tsc = fileURLToPath(new URL("bin/tsc", import.meta.resolve("@typescript/native/package.json")));
  const result = spawnSync(process.execPath, [tsc, "-p", "tsconfig.json"], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const html = firstBlock(doc, "html");
  const { outputFiles } = await build({
    absWorkingDir: cwd, entryPoints: ["src/main.ts"], bundle: true, format: "esm", outdir: "dist", write: false,
  });
  for (const file of ["dist/main.js", "dist/main.css"]) {
    assert.ok(outputFiles.some(f => f.path === join(cwd, file)), file);
    assert.ok(html.includes(`"${file}"`), file);
  }
});
