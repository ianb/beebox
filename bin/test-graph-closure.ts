import type { Metafile } from "esbuild";
import { posix } from "node:path";
import { isRelative } from "./lib/resolve-rules.ts";

/**
 * Every metafile input `start` reaches through import records, itself included.
 *
 * This is the import graph, before tree-shaking: a file the test imports but
 * whose exports it never uses is still a dep. That is a superset of the
 * per-test bundle inputs the graph used to read, which is the safe direction.
 * Dynamic `import()` and `require()` are import records too, so they count.
 */
export function importClosure(inputs: Metafile["inputs"], start: string): Set<string> {
  const seen = new Set<string>([start]);
  const stack = [start];
  for (let current = stack.pop(); current !== undefined; current = stack.pop()) {
    for (const record of inputs[current]?.imports ?? []) {
      const targets = record.external === true ? globMatches(inputs, { importer: current, pattern: record.path }) : [record.path];
      for (const target of targets) {
        if (seen.has(target)) continue;
        seen.add(target);
        stack.push(target);
      }
    }
  }
  return seen;
}

/**
 * The inputs a computed import such as `import(`./m-${name}.ts`)` bundled.
 * esbuild records it as an external glob (`./m-*.ts`) relative to the
 * importer, and lists the matched files as inputs without linking them, so the
 * closure has to match them itself. Each `*` matches across directories too: a
 * superset is safe.
 */
function globMatches(inputs: Metafile["inputs"], glob: { importer: string; pattern: string }): string[] {
  if (!glob.pattern.includes("*") || !isRelative(glob.pattern)) return [];
  const parts = posix.join(posix.dirname(glob.importer), glob.pattern).split("*");
  return Object.keys(inputs).filter((input) => matchesParts(input, parts));
}

/** Whether `text` is `parts` joined by any strings, in order. */
function matchesParts(text: string, parts: string[]): boolean {
  const first = parts[0] ?? "";
  const last = parts.at(-1) ?? "";
  if (!text.startsWith(first) || !text.endsWith(last) || text.length < first.length + last.length) return false;
  let at = first.length;
  for (const part of parts.slice(1, -1)) {
    const found = text.indexOf(part, at);
    if (found === -1 || found + part.length > text.length - last.length) return false;
    at = found + part.length;
  }
  return true;
}
