// Options for vibeCheck() and its class rules.

/** Options for the `restrict-component-classes` rule. Mirrors its `meta.schema`. */
export interface RestrictComponentClassesOptions {
  /**
   * Glob patterns matched against the `from "..."` source of imports that bring
   * in a UI component. Ignored when `matchAll` is true.
   */
  components?: string[];
  /**
   * Check every JSX element in the file regardless of import source. Default
   * false; when true, `components` is ignored.
   */
  matchAll?: boolean;
  /** Prop names to validate. Default: `["className"]`. */
  props?: string[];
  /**
   * Regex sources for allowed token shapes. Omit to use the built-in layout
   * allowlist.
   */
  allowedPatterns?: string[];
}

export interface VibeCheckOptions {
  /** Include React/JSX rules. Default false. */
  react?: boolean;
  /** Additional ignore patterns, appended to the preset's own. */
  ignores?: string[];
  /**
   * Source roots the reviewed ruleset applies to. Default `["src"]`. Add e.g.
   * `"scripts"` to hold first-party tooling outside `src/` to the same rules
   * instead of leaving them without the reviewed rules. Only affects the main
   * (non-type-aware) rule block; the type-aware scope stays src-only since it
   * needs tsconfig project membership.
   */
  roots?: string[];
  /**
   * Enable the `restrict-component-classes` rule with these options. Omit to
   * leave the rule disabled.
   */
  restrictComponentClasses?: RestrictComponentClassesOptions;
}

/** One `restricted-classes` entry. Mirrors the rule's `meta.schema`. */
export interface RestrictedClassesEntry {
  /** Patterns that must all be present for the entry to fire. */
  all: string[];
  /** Patterns any one of which makes the class set acceptable. */
  none?: string[];
  /** Files that own the shape, as globs relative to ESLint's working directory. */
  allowIn?: string[];
  message: string;
}
