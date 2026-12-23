/**
 * knip without the tests, so an export that only a test imports is reported.
 * The root `knip.ts` counts tests as consumers on purpose; the code ledger asks
 * the opposite question. The `node` and `vitest` plugins are off because they
 * add test files back as entries.
 */
import type { KnipConfig } from "knip";
import base from "../../../knip.js";

function withoutTests(patterns: unknown): string[] {
  const list: unknown[] = Array.isArray(patterns) ? patterns : [];
  return list
    .filter((pattern) => typeof pattern === "string")
    .map((pattern) => (/^test\/|\.test\.ts/.test(pattern) ? `!${pattern}` : pattern));
}

const workspaces = typeof base === "function" ? {} : (base.workspaces ?? {});

const config: KnipConfig = {
  ...base,
  node: false,
  vitest: false,
  workspaces: Object.fromEntries(
    Object.entries(workspaces).map(([name, workspace]) => [
      name,
      { ...workspace, entry: withoutTests(workspace.entry), project: withoutTests(workspace.project) },
    ]),
  ),
};

export default config;
