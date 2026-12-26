// Resolve a router "box entry" (an item from BOXES=, MAIN_BOX_DEFAULTS, or a
// worktree's default box path) into the box's directory and URL slug.
//
// An entry is a box root. The router does not inspect it: the engine that the
// hub starts decides whether it is a box it can open, and says why when it is
// not (beebox/src/lib/box-shape.ts).

import * as path from "node:path";

export interface ResolvedBoxEntry {
  /** The box root, which the hub config names. */
  contentDir: string;
  /** The URL slug this box is served under: `/<worktree>/<slug>/...`. */
  slug: string;
  /** A test box's own secret store (`TEST_BOXES=`); absent means the
   *  worktree's store. Set by the generation, never by entry resolution. */
  secretsFile?: string;
}

/** Resolve one BOXES entry: the absolute path, and its basename as the slug. */
export function resolveBoxEntry(entry: string): ResolvedBoxEntry {
  const resolved = path.resolve(entry);
  return { contentDir: resolved, slug: path.basename(resolved) };
}

/** `resolveBoxEntry` over a whole BOXES list, in order. */
export function resolveBoxEntries(entries: string[]): Promise<ResolvedBoxEntry[]> {
  return Promise.resolve(entries.map(resolveBoxEntry));
}
