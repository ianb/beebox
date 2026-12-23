/** Which slice each tracked file belongs to, and which files are left out and why. */
import type { Slices } from "./schema.js";

export type Placement =
  | { kind: "slice"; slice: string }
  | { kind: "test" }
  | { kind: "excluded"; reason: string }
  | { kind: "problem"; problem: string };

/** `a/b/` matches everything below it, `a/*` the files directly in `a`, else the exact path. */
export function matches(pattern: string, path: string): boolean {
  if (pattern.endsWith("/")) return path.startsWith(pattern);
  if (pattern.startsWith("*")) return path.endsWith(pattern.slice(1));
  if (pattern.endsWith("/*")) {
    const dir = pattern.slice(0, -1);
    return path.startsWith(dir) && !path.slice(dir.length).includes("/");
  }
  return path === pattern;
}

export function isTest(path: string): boolean {
  return /\.(?:test|tour)\.tsx?$/.test(path);
}

export function placeFile(path: string, config: Slices): Placement {
  if (isTest(path)) return { kind: "test" };
  const exclusion = config.excluded.find((rule) => matches(rule.pattern, path));
  if (exclusion !== undefined) return { kind: "excluded", reason: exclusion.reason };
  const owners = config.slices.filter(
    (slice) =>
      slice.include.some((pattern) => matches(pattern, path)) &&
      !(slice.exclude ?? []).some((pattern) => matches(pattern, path)),
  );
  const [owner] = owners;
  if (owner === undefined) return { kind: "problem", problem: "in no slice and not excluded" };
  if (owners.length > 1) {
    return { kind: "problem", problem: `in ${owners.map((slice) => slice.id).join(" and ")}` };
  }
  return { kind: "slice", slice: owner.id };
}
