// An estimate of the memory a symbol version's recording holds, for the
// symbol table's and the raster cache's idle budgets.
import { childLists } from "./nodes.js";
import type { SymbolVersion, PixelsVersion, SceneNode } from "./nodes.js";

type Version = SymbolVersion | PixelsVersion;

/** A rough size of one recorded node in bytes. */
const NODE_BYTES = 512;

function nodeCount(nodes: readonly SceneNode[], nested: Set<Version>): number {
  let n = nodes.length;
  for (const node of nodes) {
    if (node.kind === "use") nested.add(node.symbol);
    for (const list of childLists(node, { mask: "both", symbols: false })) n += nodeCount(list, nested);
  }
  return n;
}

interface Recording {
  readonly weight: number;
  readonly nested: readonly Version[];
}

const weights = new WeakMap<Version, Recording>();

/** An estimate of the bytes a version's recording holds: its deps and its pixels, or its nodes at `NODE_BYTES` each. Kept per version. */
export function recordingOf(v: Version): Recording {
  const known = weights.get(v);
  if (known !== undefined) return known;
  const deps = v.deps === undefined ? 0 : JSON.stringify(v.deps).length * 2;
  const nested = new Set<Version>();
  const weight = deps + (v.kind === "pixels" ? v.data.byteLength : Math.max(1, nodeCount(v.children, nested)) * NODE_BYTES);
  const recording = { weight, nested: [...nested] };
  weights.set(v, recording);
  return recording;
}
