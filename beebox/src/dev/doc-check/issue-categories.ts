/**
 * The issue queue's categories: the directories under `issues/` (and under
 * `issues/closed/`) that hold issue files. See issues/AGENTS.md.
 *
 * `issues/deferred/` is not a category. It holds issues parked until their
 * `activate-on` date, each naming its category in frontmatter; activation
 * moves the file into that category. A reader that accepts a deferred path
 * says so next to its check.
 */
export const ISSUE_CATEGORIES = ["bugs", "features", "code-quality", "docs-and-chores", "decisions", "exploration", "watch"] as const;

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

const CATEGORY_SET: ReadonlySet<string> = new Set(ISSUE_CATEGORIES);

export function isIssueCategory(value: string): value is IssueCategory {
  return CATEGORY_SET.has(value);
}
