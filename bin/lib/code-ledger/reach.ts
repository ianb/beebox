/**
 * How each file is reached: a walk over import edges and path references from
 * the entry points of each kind. Text references matter here because deploy
 * scripts, unit files, package scripts and bundler calls name files by path.
 */
import { posix } from "node:path";
import type { Reach } from "./schema.js";

export interface Graph {
  /** Importing or naming file to the files it reaches. */
  edges: Map<string, Set<string>>;
}

export function walk(graph: Graph, seeds: Iterable<string>): Set<string> {
  const seen = new Set<string>(seeds);
  const queue = [...seen];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const target of graph.edges.get(next) ?? []) {
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
    }
  }
  return seen;
}

const PATH_TOKEN = /[\w$./@{}-]*[\w-]\.(?:tsx?|mts|m?js|sh|py|css)\b/g;

/** Comment lines name files as cross-references, which reach nothing. */
function withoutComments(text: string, path: string): string {
  if (/\.(?:tsx?|mts|m?js|css)$/.test(path)) {
    return text.replaceAll(/^\s*(?:\/\/|\/?\*).*$/gm, "").replaceAll(/\s\/\/ .*$/gm, "");
  }
  if (/\.(?:sh|py|ya?ml|service|timer)$/.test(path)) return text.replaceAll(/^\s*#(?!!).*$/gm, "");
  return text;
}

/** Resolves path-shaped text to tracked files by unique suffix. */
export class PathIndex {
  private readonly bySuffix = new Map<string, string | null>();

  constructor(paths: Iterable<string>) {
    for (const path of paths) {
      const parts = path.split("/");
      for (let i = 0; i < parts.length; i++) {
        const suffix = parts.slice(i).join("/");
        this.bySuffix.set(suffix, this.bySuffix.has(suffix) ? null : path);
      }
    }
  }

  private lookup(suffix: string): string | null {
    const hit = this.bySuffix.get(suffix);
    if (hit !== undefined && hit !== null) return hit;
    // Source is written `.js` in specifiers and `.ts` on disk.
    if (!suffix.endsWith(".js")) return null;
    const stem = suffix.slice(0, -3);
    return this.bySuffix.get(`${stem}.ts`) ?? this.bySuffix.get(`${stem}.tsx`) ?? null;
  }

  /** Files that `path`'s code or configuration names. */
  namedIn(path: string, text: string): Set<string> {
    const named = new Set<string>();
    for (const [token] of withoutComments(text, path).matchAll(PATH_TOKEN)) {
      const relative = token.startsWith(".")
        ? posix.normalize(posix.join(posix.dirname(path), token))
        : token.replace(/^.*\$(?:\w+|{[^}]*})\/?/, "").replace(/^\/+/, "");
      const hit = this.lookup(relative);
      if (hit !== null && hit !== path) named.add(hit);
    }
    return named;
  }
}

export function reachOf(params: { graph: Graph; seeds: Record<Reach, string[]> }): Map<string, Reach[]> {
  const reach = new Map<string, Reach[]>();
  const kinds: Reach[] = ["app", "cli", "deploy", "dev", "test"];
  for (const kind of kinds) {
    for (const path of walk(params.graph, params.seeds[kind])) {
      reach.set(path, [...(reach.get(path) ?? []), kind]);
    }
  }
  return reach;
}
