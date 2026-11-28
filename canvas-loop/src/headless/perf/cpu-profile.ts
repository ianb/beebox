// `cli perf --trace`: where the page's JavaScript time went, by function,
// from the V8 CPU profile samples in a trace (`ProfileChunk` events). Self
// time is the samples a function was on top of the stack; total time the
// samples it was anywhere on the stack. The perf page is bundled with its
// identifiers kept (page.ts), so the names are the source's. Idle, program
// and garbage-collector samples are left out of the lists.

/** One function's milliseconds. */
export interface FunctionTime {
  readonly name: string;
  readonly ms: number;
}

export interface CpuProfile {
  /** Sampled milliseconds of JavaScript (idle, program and GC samples left out). */
  readonly ms: number;
  readonly self: readonly FunctionTime[];
  readonly total: readonly FunctionTime[];
}

interface Node {
  readonly id: number;
  readonly parent?: number;
  readonly name: string;
}

const NOT_JS = new Set(["(idle)", "(program)", "(garbage collector)", "(root)"]);

const get = (o: unknown, k: string): unknown => (typeof o === "object" && o !== null ? Reflect.get(o, k) : undefined);

function nodesOf(profile: unknown): Node[] {
  const nodes = get(profile, "nodes");
  if (!Array.isArray(nodes)) return [];
  return nodes.flatMap((n: unknown) => {
    const id = get(n, "id");
    const parent = get(n, "parent");
    const name = get(get(n, "callFrame"), "functionName");
    if (typeof id !== "number") return [];
    return [{ id, ...(typeof parent === "number" ? { parent } : {}), name: typeof name === "string" && name !== "" ? name : "(anonymous)" }];
  });
}

const top = (m: Map<string, number>, n: number): FunctionTime[] =>
  [...m.entries()]
    .filter(([name]) => !NOT_JS.has(name))
    .map(([name, ms]) => ({ name, ms }))
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, n);

/** The `limit` functions with the most self and the most total time in the trace's CPU profile samples. */
export function cpuProfile(events: readonly unknown[], limit: number): CpuProfile {
  // Nodes arrive across chunks, each profile (pid and profile id) numbering its own.
  const nodes = new Map<string, Node>();
  const samples: { profile: string; node: number; ms: number }[] = [];
  for (const e of events) {
    if (get(e, "name") !== "ProfileChunk") continue;
    const profile = `${String(get(e, "pid"))}:${String(get(e, "id"))}`;
    const data = get(get(e, "args"), "data");
    const cpu = get(data, "cpuProfile");
    for (const n of nodesOf(cpu)) nodes.set(`${profile}:${String(n.id)}`, n);
    const ids = get(cpu, "samples");
    const deltas = get(data, "timeDeltas");
    if (!Array.isArray(ids)) continue;
    for (const [i, id] of ids.entries()) {
      const dt: unknown = Array.isArray(deltas) ? deltas[i] : 0;
      if (typeof id === "number") samples.push({ profile, node: id, ms: (typeof dt === "number" ? dt : 0) / 1000 });
    }
  }
  const self = new Map<string, number>();
  const total = new Map<string, number>();
  let js = 0;
  for (const s of samples) {
    const leaf = nodes.get(`${s.profile}:${String(s.node)}`);
    if (leaf === undefined) continue;
    self.set(leaf.name, (self.get(leaf.name) ?? 0) + s.ms);
    if (!NOT_JS.has(leaf.name)) js += s.ms;
    // A recursive function counts once per sample in total time.
    const onStack = new Set<string>();
    for (let n: Node | undefined = leaf; n !== undefined; n = n.parent === undefined ? undefined : nodes.get(`${s.profile}:${String(n.parent)}`)) onStack.add(n.name);
    for (const name of onStack) total.set(name, (total.get(name) ?? 0) + s.ms);
  }
  return { ms: js, self: top(self, limit), total: top(total, limit) };
}
