// ⚠️ DO NOT disable or turn "off" any lint rule here without very clear and
// explicit permission from the user. Every rule in personal-vibe-check is a
// deliberate choice, and several restate code-style.md. Silently disabling a
// rule to make a new preset land (or to dodge a wave of violations) is exactly
// how this config ended up lying about our style for months. If a rule is
// genuinely wrong, raise it — don't quietly switch it off. code-style.md
// ("Lint rule suppression") has the rules and that history.
import { builtinModules } from "node:module";
import { vibeCheck } from "@ianbicking/personal-vibe-check/eslint";
import tapCheck from "@ianbicking/tap-check/eslint";

// Session creation has one owner. Four call sites used to reach
// `registry.createNew()` independently — the send route, capture and bulk
// delivery, and both schedule-fire fallbacks — with nothing making them agree,
// so a capture delivering while the composer sent produced two chats for one
// intended conversation. `core/chat/session/target.ts` is the only caller now;
// everything else asks it to resolve a `ChatTargetSpec`.
//
// Expressed with `no-restricted-properties` rather than `no-restricted-syntax`
// on purpose: a second `no-restricted-syntax` entry REPLACES the preset's,
// which is where the repo-wide `as`-cast ban lives (verified — a bare
// `v as string` passed lint while this was a syntax rule).
const noDirectCreateNew = {
  property: "createNew",
  message:
    "Don't call registry.createNew() directly — resolve a ChatTargetSpec through resolveChatTarget() (core/chat/session/target.ts) so one place decides who creates the chat.",
};
// A card type's LIST COMPONENT lives beside its schema:
// `src/schemas/<type>/list-entry.tsx` (boxholder decision, 2026-09-20 — "I
// want each component to live alongside the rest of the schema"; a directory
// member, like the rest of a card type's files, not a flat
// `<type>.list-entry.tsx`). It is frontend code in a backend tree, so it gets
// fenced three ways here:
//
//  1. It is linted with the REACT profile, not the backend one (the block
//     below re-runs the preset with `react: true`, scoped to this glob).
//  2. It may reach the rest of the source tree by TYPE import only — except
//     `src/shared/` (isomorphic) and `src/frontend/` (its own half). So a
//     list component can never drag the backend graph into the client bundle.
//  3. No other module may import it. The backend tsconfig excludes the glob,
//     and the ban below covers the rest of `src/`.
//
// `src/frontend/vite.config.ts` aliases `@schemas/*.list-entry` — and only
// that spelling — so `file-types/builtins.tsx` can import it by the type-only
// alias without opening the alias for anything else.
const LIST_ENTRY_GLOB = "src/schemas/*/list-entry.tsx";
const LIST_ENTRY_IMPORT_PATTERNS = ["**/list-entry", "**/list-entry.js", "**/list-entry.tsx"];
const LIST_ENTRY_IMPORT_MESSAGE =
  "A *.list-entry.tsx file is frontend code: React, the DOM, and the frontend's own modules. Only src/frontend/src/file-types/builtins.tsx imports one.";
// A plugin (`src/plugins/<name>/`, plan:plugins) is a library a box
// completes through stubs, published as `beebox/plugins/<name>`. Its files
// import only `src/exports/*`, `src/cards/plugin-definition.ts`, their own
// directory, and packages — the editor-side mirror of the `plugin-imports`
// layout rule (`src/dev/layout/check/rules/plugin-imports.ts`), which is the
// enforcement (it resolves paths; this regex matches the written specifier
// of a file directly in the plugin directory: any `../` import except
// `../../exports/<module>` and `../../cards/plugin-definition.js`. A
// gitignore `group` cannot say this, since `../*` matches `..` and an
// excluded directory's children cannot be re-included). `view.tsx` is the
// plugin's browser view module: frontend code in a backend tree, fenced like
// a list component (React profile, frontend tsconfig), and it may not import
// a Node builtin.
const PLUGIN_GLOB = "src/plugins/**/*.{ts,tsx}";
const PLUGIN_VIEW_GLOB = "src/plugins/*/view.tsx";
const PLUGIN_IMPORT_MESSAGE =
  "A plugin file imports only beebox/src/exports/*, src/cards/plugin-definition.ts, its own directory, and packages (layout rule plugin-imports).";
/**
 * A relative import that climbs out of the plugin directory (`depth` `../`
 * segments from a file that deep inside it) is allowed only when it lands on
 * the public export surface or the plugin contract. Shallower climbs stay
 * inside the plugin and are fine.
 */
function pluginImportRegex(depth: number): string {
  return String.raw`^(?:\.\./){${String(depth)}}(?!\.\./(?:exports/[^/]+|cards/plugin-definition\.js)$)`;
}
/** Files directly in `src/plugins/<name>/`, one level down, two levels down. */
const PLUGIN_DEPTH_GLOBS: ReadonlyArray<{ files: string[]; depth: number }> = [
  { files: ["src/plugins/*/*.{ts,tsx}"], depth: 1 },
  { files: ["src/plugins/*/*/*.{ts,tsx}"], depth: 2 },
  { files: ["src/plugins/*/*/*/*.{ts,tsx}"], depth: 3 },
];
function pluginImportPatterns(depth: number): Array<{ group?: string[]; regex?: string; message: string }> {
  return [
    { group: LIST_ENTRY_IMPORT_PATTERNS, message: PLUGIN_IMPORT_MESSAGE },
    { regex: pluginImportRegex(depth), message: PLUGIN_IMPORT_MESSAGE },
  ];
}
const PLUGIN_IMPORT_PATTERNS = pluginImportPatterns(1);
const NODE_BUILTIN_PATTERNS = ["node:*", ...builtinModules.filter((name) => !name.startsWith("_"))];

export default [
  // `roots` extends the reviewed ruleset to first-party tooling under scripts/
  // (migrators etc.), which otherwise gets none of the reviewed ruleset —
  // same rules as src/, not a weakening. See the per-edit
  // lint hook: this is what stops it flagging scripts with rules src/ is held to
  // deliberately (and `lint` below now covers scripts/ too).
  // `test` in roots (added 2026-07-15): test/ is held to the same reviewed
  // ruleset as src/ — previously it fell through to an unreviewed base,
  // whose extra bans (`??`, inline unions, process.env["X"], fs-filename) were
  // NOT house style and made per-edit hook reports on test files misleading. `pnpm lint` and lint-staged enforce it.
  ...vibeCheck({ react: false, roots: ["src", "test"], ignores: ["src/frontend/**", "**/*.mjs"] }),
  // The React profile, scoped to list components (see LIST_ENTRY_GLOB above).
  // Every entry is re-scoped to the glob so nothing else in this package picks
  // up React rules.
  ...vibeCheck({ react: true }).map(config => ({ ...config, files: [LIST_ENTRY_GLOB] })),
  {
    // Type-aware rules need the program this file actually belongs to. The
    // package tsconfig excludes the glob (it is not backend code), so point
    // the parser at the frontend project, which includes it.
    files: [LIST_ENTRY_GLOB],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: ["./src/frontend/tsconfig.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      "max-params": ["error", 2],
      // Kept off deliberately. personal-vibe-check itself disables this as
      // "nonsensical" (requires className on every JSX element), but its preset
      // re-enables it for .tsx/JSX files — where our schema files (e.g.
      // capture-session.tsx) legitimately render className-free elements.
    },
  },
  // NOTE: The block above once also turned off 16 more rules, added when
  // personal-vibe-check was integrated (2026-02-14), silently disabling a
  // chunk of our own documented style. A 2026-05-30 audit re-enabled them and
  // burned the debt to zero; see code-style.md ("Lint rule suppression").
  {
    // return-await (personal-vibe-check, enabled repo-wide) is off for route
    // handlers specifically: 30 of ~35 backend hits are Fastify
    // `return reply.send(...)` inside a try-block whose catch re-sends on
    // error. Forcing `await` there routes a rejected send into the catch
    // block, which sends a *second* response and throws
    // FST_ERR_REP_ALREADY_SENT — the rule would introduce the exact bug
    // class it exists to prevent, so this directory is carved out rather
    // than the rule being weakened project-wide (measured 2026-07,
    // issues/closed/code-quality/2026-07-06-deferred-lint-rules.md).
    files: ["src/webapp/routes/**/*.ts"],
    rules: {
      "@typescript-eslint/return-await": "off",
    },
  },
  {
    // A list component reads its schema for TYPES and renders; a value import
    // from the schemas/core/cards trees would put backend modules in the
    // client bundle. `src/shared/` and `src/frontend/` stay value-legal.
    files: [LIST_ENTRY_GLOB],
    rules: {
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "./**",
                "../cards/**",
                "../cli/**",
                "../connectors/**",
                "../core/**",
                "../dev/**",
                "../hub/**",
                "../lib/**",
                "../schemas/**",
                "../scenario/**",
                "../services/**",
                "../types/**",
                "../webapp/**",
              ],
              allowTypeImports: true,
              message:
                "A *.list-entry.tsx file may import backend source (its schema, core, cards) as TYPES only — `import type …`. Values may come from src/shared/ and src/frontend/ only; anything else would bundle backend code into the client.",
            },
          ],
        },
      ],
    },
  },
  {
    // Nothing but the frontend registry imports a list component, and it does
    // so through the `@schemas/*.list-entry` Vite alias.
    files: ["src/**/*.{ts,tsx}", "test/**/*.ts"],
    ignores: [LIST_ENTRY_GLOB],
    rules: {
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: LIST_ENTRY_IMPORT_PATTERNS,
              message: LIST_ENTRY_IMPORT_MESSAGE,
            },
          ],
        },
      ],
    },
  },
  {
    // Every Git child gets the allowlisted environment of src/lib/git/env.ts
    // (`boxGit`): an agent's hook or `.git/config` command runs with it.
    // Repeated from the block above because this one REPLACES the rule.
    files: ["src/**/*.{ts,tsx}"],
    ignores: [LIST_ENTRY_GLOB, "src/lib/git/env.ts", "src/dev/**", "src/scripts/**", "src/frontend/**"],
    rules: {
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "simple-git",
              importNames: ["simpleGit", "default"],
              allowTypeImports: true,
              message: "Use boxGit from src/lib/git/env.ts, so the Git child gets the allowlisted environment.",
            },
          ],
          patterns: [
            {
              group: LIST_ENTRY_IMPORT_PATTERNS,
              message: LIST_ENTRY_IMPORT_MESSAGE,
            },
          ],
        },
      ],
    },
  },
  // The React profile and the frontend program for plugin view modules (see
  // PLUGIN_VIEW_GLOB above), the same fencing list components get.
  ...vibeCheck({ react: true }).map(config => ({ ...config, files: [PLUGIN_VIEW_GLOB] })),
  {
    files: [PLUGIN_VIEW_GLOB],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: ["./src/frontend/tsconfig.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: [PLUGIN_GLOB],
    rules: { "no-restricted-imports": "off" },
  },
  ...PLUGIN_DEPTH_GLOBS.map(({ files, depth }) => ({
    files,
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", { patterns: pluginImportPatterns(depth) }],
    },
  })),
  {
    // Repeated because this block REPLACES the rule for the view module.
    files: [PLUGIN_VIEW_GLOB],
    rules: {
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            ...PLUGIN_IMPORT_PATTERNS,
            {
              group: NODE_BUILTIN_PATTERNS,
              message: "A plugin view.tsx is bundled for the browser; it may not import a Node builtin.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    // Only the owner is exempt. `registry.ts` defines `createNew` but no longer
    // calls it, and a method definition is not a member access — so it needs no
    // exemption, and a future `this.createNew()` there is caught like any other.
    ignores: ["src/core/chat/session/target.ts"],
    rules: {
      "no-restricted-properties": ["error", noDirectCreateNew],
    },
  },
  {
    // Box-request handlers must not stash data in the shared host temp dir:
    // multiple boxes on one host collide on a fixed `os.tmpdir()` path, and
    // user content lands outside the box it belongs to. Use the box-scoped,
    // swept `<boxRoot>/tmp/` via `ensureBoxTmpDir(boxRoot)`/`boxTmpDir(boxRoot)`
    // from `src/lib/box-tmp.ts`. (CLI/dev tooling under src/cli, src/dev, and
    // build scratch under src/webapp/views legitimately use host tmp and are
    // out of scope.) Uses `no-restricted-properties`, not the preset's
    // `no-restricted-syntax`, so the repo-wide `as`-cast ban still applies here.
    files: ["src/webapp/routes/**/*.ts", "src/webapp/trpc/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        // Repeated because this block REPLACES the rule for these files.
        noDirectCreateNew,
        {
          object: "os",
          property: "tmpdir",
          message:
            "Box-request handlers must not use host os.tmpdir(). Use ensureBoxTmpDir(boxRoot) / boxTmpDir(boxRoot) from src/lib/box-tmp.ts — the box-scoped, swept <boxRoot>/tmp/.",
        },
      ],
      // The named-import form of the same ban. The base rule is separate from
      // `@typescript-eslint/no-restricted-imports`, so those restrictions stay.
      "no-restricted-imports": [
        "error",
        {
          paths: ["node:os", "os"].map((name) => ({
            name,
            importNames: ["tmpdir"],
            message:
              "Box-request handlers must not use host os.tmpdir(). Use ensureBoxTmpDir(boxRoot) / boxTmpDir(boxRoot) from src/lib/box-tmp.ts — the box-scoped, swept <boxRoot>/tmp/.",
          })),
        },
      ],
    },
  },
  {
    // Tests compare whole values with t.check (docs/testing/check.md). These
    // rules flag the lossy shapes agents write (a length, a JSON string, a
    // boolean, a comparison), a `void` that drops a check's promise, and tap's
    // own asserts.
    // src/frontend/eslint.config.ts sets the same rules for the frontend's tests.
    files: ["test/**/*.ts"],
    plugins: { "tap-check": tapCheck },
    rules: {
      "tap-check/check-whole-value": "error",
      "tap-check/no-voided-check": "error",
      "tap-check/no-tap-assert": "error",
    },
  },
];
