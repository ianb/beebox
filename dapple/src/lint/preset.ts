import type { Linter } from "eslint";
import type { VibeCheckOptions } from "./options.ts";
import { baseConfig } from "./preset/base-config.ts";
import { disabledRules } from "./preset/disabled-rules.ts";
import { enabledRules } from "./preset/enabled-rules.ts";
import { globalOverrides } from "./preset/global-overrides.ts";
import { mainPlugins } from "./preset/main-plugins.ts";
import { reactRules } from "./preset/react-rules.ts";
import { outlineNeedsFocusStyle } from "./preset/restricted-class-entries.ts";
import { tsxOverride } from "./preset/tsx-overrides.ts";

// The rule choices and their rationale comments live in `preset/`, one module
// per concern: `enabled-rules.ts` and `disabled-rules.ts` (reviewed and
// accepted / rejected), `react-rules.ts`, `global-overrides.ts` (retirements,
// test-file budgets, type-aware rules), and `tsx-overrides.ts` (react:false
// `.tsx`). This file only assembles them in order.

/**
 * Returns a flat ESLint config array.
 *
 * The options are documented on `VibeCheckOptions` in `options.ts`.
 */
export function vibeCheck(options?: VibeCheckOptions): Linter.Config[] {
  const react = options?.react;
  const extraIgnores = options?.ignores ?? [];
  const roots = options?.roots ?? ["src"];
  const restrictClassesOptions = options?.restrictComponentClasses ?? null;

  const exts = "{ts,tsx,js,jsx}";
  const filePatterns = roots.map((r) => `${r}/**/*.${exts}`);

  return [
    ...baseConfig,
    {
      ignores: ["node_modules/**", "dist/**", "build/**", "out/**", "*.mjs", ...extraIgnores],
    },
    {
      files: filePatterns,
      plugins: mainPlugins(react),
      settings: react ? { react: { version: "detect" } } : {},
      rules: {
        ...enabledRules,
        ...(react ? reactRules : {}),
        ...disabledRules,
        ...(restrictClassesOptions !== null
          ? { "personal-vibe-check/restrict-component-classes": ["error", restrictClassesOptions] }
          : {}),
      },
    },
    ...globalOverrides,
    // react:false `.tsx` overrides; see tsx-overrides.ts.
    ...(react ? [] : [tsxOverride]),
  ];
}

export { outlineNeedsFocusStyle };

// Default export for backward compatibility
export default vibeCheck;
