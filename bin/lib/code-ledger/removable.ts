/** What would go if a set of features were removed together. */
import type { Facts, Row } from "./schema.js";

export interface Removable {
  files: string[];
  lines: number;
  tests: string[];
  testLines: number;
  /** Kept files that import a removed one, and so must change first. */
  edits: string[];
}

export function removableFor(params: { removed: ReadonlySet<string>; rows: Row[]; facts: Facts }): Removable {
  const { removed, rows, facts } = params;
  const gone = new Set(
    rows.filter((row) => row.features.length > 0 && row.features.every((id) => removed.has(id))).map((row) => row.path),
  );
  const files = facts.files.filter((file) => gone.has(file.path));
  const tests = facts.tests.filter((test) => test.imports.length > 0 && test.imports.every((path) => gone.has(path)));
  const edits = new Set(files.flatMap((file) => file.importers).filter((path) => !gone.has(path)));
  const sum = (list: { lines: number }[]): number => list.reduce((total, item) => total + item.lines, 0);
  return {
    files: files.map((file) => file.path),
    lines: sum(files),
    tests: tests.map((test) => test.path),
    testLines: sum(tests),
    edits: [...edits].toSorted(),
  };
}
