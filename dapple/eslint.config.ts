import { vibeCheck } from "./src/lint/preset.ts";
// Self-host the TEA plugin through the package's own "./eslint" export (the
// exports map, not a relative path) — proving the subpath resolves.
import teaPlugin from "@ianb/dapple/eslint";

// Full strict preset, no per-project rule loosening. `roots` holds examples/,
// test/, the site build and its gallery to the same reviewed ruleset as src/ (the type-aware block inside
// the preset stays src-only, since it needs tsconfig project membership).
// `react: true` because the `./react` subpath (src/react/) and the dev-demo/
// bundle are .tsx — the React/JSX/hooks rules ADD to the preset and are inert
// on the package's non-JSX .ts files (they key off components/hooks/JSX).
const base = vibeCheck({
  react: true,
  roots: ["src", "test", "site", "gallery"],
  ignores: ["**/*.mjs", "out/**", "experiments/**", "test/docs/knowledge-audit/figure.ts"],
});

// The TEA discipline (see docs/contract.md) applies to TEA figures only: it keys off
// the `figure.ts` entry and `*-tea.ts` helpers. `configs.recommended` bundles the tea/* rules,
// the no-restricted-imports framework restriction and type-aware Msg-switch
// exhaustiveness (src/ and test/ are in the tsconfig include); it only ADDS rules
// on top of the preset, or repeats a preset rule with the preset's options.
const teaSketches = teaPlugin.configs.recommended;

// Boxholder-authorized loosening for figures only (src/examples, and the
// renderer fixture figures in test/gpu/<name>/), and the site's gallery figures
// (boxholder, 2026-12-09: "examples don't have to fit our strict lint").
// 2026-07-14: figures carry declarative scene data (palettes, layer configs,
// creature geometry) that the preset's library-code cap of 300 punishes.
// 2026-11-11: a figure is a drawing iterated in short render cycles, not
// long-lived library code; the brush round-1 drawers each rewrote working
// helpers to satisfy these rules before their first render. Relaxed are the
// rules they hit: positional/default params, function and file length, `1.0`
// literals, plain `Error`, and in-place `reverse()`. Unused-variable and type
// rules stay.
const sketchLineBudget = {
  files: ["src/examples/**/*.ts", "test/gpu/*/*-tea.ts", "gallery/**/*-tea.ts", "**/figure.ts"],
  rules: {
    "max-lines": "off",
    "max-params": "off",
    "default/no-default-params": "off",
    "max-lines-per-function": "off",
    "unicorn/no-zero-fractions": "off",
    "error/no-generic-error": "off",
    "error/require-custom-error": "off",
    "error/no-literal-error-message": "off",
    "unicorn/no-array-reverse": "off",
  },
};

export default [...base, teaSketches, sketchLineBudget];
