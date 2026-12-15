/**
 * `eslint-plugin-tea` — the dapple TEA (Elm-Architecture) figure discipline
 * as a real ESLint plugin (the package's `./eslint` export). Plain TypeScript,
 * no build step: ESLint 9 bundles jiti and loads `.ts` config/plugin files
 * through it directly, so there is nothing to compile the rules through.
 *
 * The types + runtime deep-freeze already make violations fail; these rules are
 * the belt that fails them at lint time, before a run, with a clear message.
 *
 * Rules (also available as named exports):
 *   - no-module-state    — no top-level `let`/`var` (all state lives in Model).
 *   - no-model-mutation  — no assignment/delete/mutating-method on `model.…`.
 *   - no-async-sketch    — no async/await/.then/new Promise (runs are sync).
 *   - no-classes         — no class declarations/expressions.
 *
 * `configs.recommended` is a flat-config block bundling those four rules, the
 * `no-restricted-imports` framework-import restriction, and the type-aware
 * `@typescript-eslint/switch-exhaustiveness-check` (exhaustive `Msg` switch),
 * scoped to `figure.ts` and `*-tea.ts` files. The last needs a type-aware typescript-eslint
 * setup (the `@typescript-eslint` plugin and parser registered); the block sets
 * `parserOptions.projectService`, so a figure must be in a tsconfig project.
 *
 * `no-classes` is a custom rule rather than a config-level `no-restricted-syntax`
 * entry on purpose: adding a second `no-restricted-syntax` for the figure dirs
 * would replace (not extend) the vibe-check preset's own selectors there,
 * silently weakening the shared config. A standalone rule composes cleanly.
 */
import { HELPERS, IMAGE_EXTENSIONS, IMAGE_FILE_PATTERN, SKETCH_IMPORT_PATTERN } from "../core/helper-modules.js";
import type { ESLint, Linter, Rule } from "eslint";
import type * as ESTree from "estree";

/** Walk a MemberExpression chain down to its base object node. */
function rootObject(node: ESTree.Node): ESTree.Node {
  let current = node;
  while (current.type === "MemberExpression") current = current.object;
  return current;
}

/** True when a MemberExpression is rooted at an identifier named `model`. */
function rootedAtModel(memberExpression: ESTree.MemberExpression): boolean {
  const root = rootObject(memberExpression);
  return root.type === "Identifier" && root.name === "model";
}

// Array/Map/Set methods that mutate in place.
const MUTATORS: ReadonlySet<string> = new Set([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
  "set",
  "add",
  "delete",
  "clear",
]);

const noModuleState: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Disallow top-level let/var in figure modules; all state lives in Model." },
    schema: [],
    messages: {
      moduleState:
        "No module-level `{{kind}}` in a figure — all mutable state must live in Model and change only via `update`. Use `const` for fixed data/functions.",
    },
  },
  create(context) {
    return {
      VariableDeclaration(node) {
        if (node.parent.type !== "Program") return;
        if (node.kind === "const") return;
        context.report({ node, messageId: "moduleState", data: { kind: node.kind } });
      },
    };
  },
};

const noModelMutation: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Disallow mutating a `model` parameter; return a new Model instead." },
    schema: [],
    messages: {
      mutation: "Don't mutate `model` — `update` must return a new Model. Build and return a fresh value instead.",
    },
  },
  create(context) {
    function report(node: ESTree.Node) {
      context.report({ node, messageId: "mutation" });
    }
    return {
      AssignmentExpression(node) {
        if (node.left.type === "MemberExpression" && rootedAtModel(node.left)) report(node);
      },
      UpdateExpression(node) {
        if (node.argument.type === "MemberExpression" && rootedAtModel(node.argument)) report(node);
      },
      UnaryExpression(node) {
        if (node.operator === "delete" && node.argument.type === "MemberExpression" && rootedAtModel(node.argument)) {
          report(node);
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression" || callee.computed) return;
        if (callee.property.type !== "Identifier" || !MUTATORS.has(callee.property.name)) return;
        if (rootedAtModel(callee)) report(node);
      },
    };
  },
};

const noAsyncSketch: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Disallow async/await/.then/new Promise in figure modules." },
    schema: [],
    messages: {
      async: "No async in a figure — {{what}}. Runs are synchronous and deterministic.",
    },
  },
  create(context) {
    function reportAsyncFn(
      node: ESTree.FunctionDeclaration | ESTree.FunctionExpression | ESTree.ArrowFunctionExpression,
    ) {
      if (node.async) context.report({ node, messageId: "async", data: { what: "`async` functions are not allowed" } });
    }
    return {
      FunctionDeclaration: reportAsyncFn,
      FunctionExpression: reportAsyncFn,
      ArrowFunctionExpression: reportAsyncFn,
      AwaitExpression(node) {
        context.report({ node, messageId: "async", data: { what: "`await` is not allowed" } });
      },
      NewExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "Promise") {
          context.report({ node, messageId: "async", data: { what: "`new Promise` is not allowed" } });
        }
      },
      MemberExpression(node) {
        if (!node.computed && node.property.type === "Identifier" && node.property.name === "then") {
          context.report({ node, messageId: "async", data: { what: "`.then` is not allowed" } });
        }
      },
    };
  },
};

const noClasses: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Disallow class declarations/expressions in figure modules." },
    schema: [],
    messages: {
      noClass: "No classes in a figure — model state as plain data and modes as a discriminated-union field.",
    },
  },
  create(context) {
    function report(node: ESTree.Node) {
      context.report({ node, messageId: "noClass" });
    }
    return { ClassDeclaration: report, ClassExpression: report };
  },
};

// Named rule exports (standard plugin shape) alongside the aggregate `rules` map.
export { noModuleState, noModelMutation, noAsyncSketch, noClasses };

/**
 * Figures may import ONLY the dapple framework — the bare package name —
 * and its pure `/motion` helpers. Bans npm packages, node builtins, relative
 * reaches into framework internals, and other subpaths: the figure's
 * capabilities arrive through Msg/UpdateTools/DrawTools. Shared here so `configs.recommended` and any hand-rolled block use
 * the identical pattern.
 */
export const teaImportRestriction: { patterns: Array<{ regex: string; message: string }> } = {
  patterns: [
    {
      // Sibling `*-tea.ts` helpers are allowed (boxholder-approved 2026-11-11: animated
      // figures were forced into single 1,500-line files); the helpers carry the same
      // TEA discipline because the lint applies to them by name.
      // The pure helper subpaths are allowed too (boxholder-approved 2026-11-21): functions
      // with no capability, which figures need at module level and in helper code that gets
      // no DrawTools or UpdateTools. The list is helper-modules.ts's.
      // A sibling image file is allowed too (boxholder-approved 2026-11-21): its import is its bytes (docs/draw-images.md).
      regex: `^(?!${SKETCH_IMPORT_PATTERN.slice(1, -1)}$|\\./[\\w.-]+-tea\\.js$|\\./[\\w.-]+${IMAGE_FILE_PATTERN}).+`,
      message: `Figures may import only the dapple framework types (@ianb/dapple), its pure helpers (@ianb/dapple/${HELPERS.join(", /")}), sibling ./<name>-tea.js helpers and sibling image files (./<name>.${IMAGE_EXTENSIONS.join(", .")}, in lower or upper case).`,
    },
  ],
};

// `rules`/`configs` are typed via `satisfies` rather than a plain `ESLint.Plugin`
// annotation so the named keys stay concrete (no `Record<string, …>` index
// signature) — that keeps `plugin.rules["no-module-state"]` and
// `plugin.configs.recommended` free of the `| undefined` that
// `noUncheckedIndexedAccess`/optional `Plugin` properties would otherwise add,
// for every consumer (this file, the test, `eslint.config.ts`).
const plugin = {
  meta: { name: "eslint-plugin-tea" },
  rules: {
    "no-module-state": noModuleState,
    "no-model-mutation": noModelMutation,
    "no-async-sketch": noAsyncSketch,
    "no-classes": noClasses,
  },
} satisfies ESLint.Plugin;

/**
 * The TEA discipline as a ready-to-spread flat-config block, scoped to the
 * `figure.ts` and `*-tea.ts` files, with type-aware exhaustiveness on the `Msg` switch (Elm's
 * exhaustive `case`): a bare `default:` does not count, so a new message type
 * fails lint until the switch names it. Needs a type-aware typescript-eslint
 * setup; a figure must be in a tsconfig project. Spread this after your base
 * config; its exhaustiveness options match the shared preset's, so the shared
 * config is never weakened.
 */
const recommended = {
  files: ["**/figure.ts", "**/*-tea.ts"],
  plugins: { tea: plugin },
  languageOptions: { parserOptions: { projectService: true } },
  rules: {
    "tea/no-module-state": "error",
    "tea/no-model-mutation": "error",
    "tea/no-async-sketch": "error",
    "tea/no-classes": "error",
    "no-restricted-imports": ["error", teaImportRestriction],
    "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true, allowDefaultCaseForExhaustiveSwitch: true }],
  },
} satisfies Linter.Config;

const pluginWithConfigs = {
  ...plugin,
  configs: { recommended },
} satisfies ESLint.Plugin;

export default pluginWithConfigs;
