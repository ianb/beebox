import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
// Self-reference the package by its published name (what a sibling workspace
// package does). That this file typechecks proves the "." export resolves for a
// NodeNext consumer.
import { SeededRandom, formatArgs, isPathShape } from "@ianb/dapple";
import type { Msg, ParamsDecl, Style } from "@ianb/dapple";
import type * as Styles from "@ianb/dapple/browser/figure.css";

// Name the imported types so the compiler must resolve them (unused-var-safe).
type _Msg = Msg;
type _Params = ParamsDecl;
type _Style = Style;

test("core values are usable through the package name (self-reference)", () => {
  const a = new SeededRandom(42);
  const b = new SeededRandom(42);
  assert.equal(a.next(), b.next(), "seeded PRNG is deterministic");
  assert.equal(formatArgs(["x", 1, true]), "x 1 true", "formatArgs joins args");
  assert.equal(isPathShape([["M", 0, 0]]), true, "isPathShape tells a path from a polygon");
});

// Probe a subpath in a bare process and report which heavy deps its import
// graph pulled into require.cache. `@napi-rs/canvas` (native, CJS) and `react`
// (CJS) both land in require.cache when loaded, so their absence is observable.
// The child prints "<napi>,<react>" as booleans — no JSON, so no parse-boundary
// cast is needed on this side.
function probeDeps(specifier: string): { napi: boolean; react: boolean } {
  const script = [
    'import { createRequire } from "node:module";',
    'const require = createRequire(process.cwd() + "/x.js");',
    `await import(${JSON.stringify(specifier)});`,
    "const keys = Object.keys(require.cache);",
    'const napi = keys.some((k) => k.includes("@napi-rs") && k.includes("canvas"));',
    "const react = keys.some((k) => /[\\\\/]react[\\\\/]/.test(k));",
    "process.stdout.write(`${napi},${react}`);",
  ].join("\n");
  const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    encoding: "utf8",
  });
  const [napi, react] = out.trim().split(",");
  return { napi: napi === "true", react: react === "true" };
}

test('importing "." resolves neither the native @napi-rs/canvas backend nor react', () => {
  const core = probeDeps("@ianb/dapple");
  assert.equal(core.napi, false, "core entry is free of the native canvas dep");
  assert.equal(core.react, false, "core entry is free of react");
  // Positive control: the headless entry does pull the native backend in.
  assert.equal(probeDeps("@ianb/dapple/headless").napi, true, "headless entry loads the native canvas dep");
});

test('importing "./browser" resolves neither the native backend nor react', () => {
  // The browser mount API shares the TEA validator with the headless loader,
  // but must never drag in the napi canvas backend (browsers have their own
  // canvas) or react (mountFigure is the React-free path).
  const browserDeps = probeDeps("@ianb/dapple/browser");
  assert.equal(browserDeps.napi, false, "browser mount is free of the native canvas dep");
  assert.equal(browserDeps.react, false, "browser mount is free of react");
});

test('importing "./eslint" resolves neither the native backend nor react', () => {
  const eslintDeps = probeDeps("@ianb/dapple/eslint");
  assert.equal(eslintDeps.napi, false, "eslint plugin is free of the native canvas dep");
  assert.equal(eslintDeps.react, false, "eslint plugin is free of react");
});

test("the browser stylesheet resolves as CSS at runtime and has a types export for side-effect imports", () => {
  assert.match(import.meta.resolve("@ianb/dapple/browser/figure.css"), /\/src\/browser\/figure\.css$/u);
  // A type-only lookup also fails on a missing declaration when the compiler
  // doesn't check side-effect imports. Node never needs to execute the CSS.
  type _Styles = typeof Styles;
});
