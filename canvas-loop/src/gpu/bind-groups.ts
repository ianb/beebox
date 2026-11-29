// Bind groups kept between frames, by the identity of what they bind: the
// layout, and per binding a texture (bound as its whole view) or a buffer
// range. A frame made about 690 (plan:canvas-loop-memory, Track 14); a warm
// frame whose textures come back from the pool and whose arena slices land
// where they did makes none. Identities are numbers never reused, so a group
// that binds a destroyed texture or buffer (pool trim, image eviction, arena
// pages dropped, a device lost and opened again) is never asked for again;
// a group unused for `KEEP_FRAMES` frames is dropped.

/** What one binding holds: a texture, bound as its default view, or a buffer range. */
export type Bound = GPUTexture | GPUBufferBinding;

const KEEP_FRAMES = 2;

const ids = new WeakMap<object, number>();
let nextId = 1;
/** A number for `o`, never given to another object. */
export function idOf(o: object): number {
  let id = ids.get(o);
  if (id === undefined) {
    id = nextId++;
    ids.set(o, id);
  }
  return id;
}

const isTexture = (b: Bound): b is GPUTexture => "createView" in b;

export class BindGroups {
  readonly #device: GPUDevice;
  readonly #enabled: boolean;
  readonly #groups = new Map<string, { group: GPUBindGroup; frame: number }>();
  #frame = 0;
  /** Bind groups made since this cache was made (tests). */
  created = 0;

  /** Disabled, it makes a new group every time (a reference renderer with `caches: false`). */
  constructor(device: GPUDevice, enabled: boolean) {
    this.#device = device;
    this.#enabled = enabled;
  }

  /** A new frame: groups no frame used for `KEEP_FRAMES` frames go. */
  beginFrame(): void {
    this.#frame++;
    for (const [k, e] of this.#groups) if (e.frame < this.#frame - KEEP_FRAMES) this.#groups.delete(k);
  }

  /** The group for `layout` binding `bound[i]` at binding `i` (a hole binds nothing there). */
  get(...[layout, bound]: [GPUBindGroupLayout, readonly (Bound | undefined)[]]): GPUBindGroup {
    let key = String(idOf(layout));
    for (const b of bound) {
      if (b === undefined) key += ",";
      else if (isTexture(b)) key += `,t${idOf(b)}`;
      else key += `,b${idOf(b.buffer)}@${b.offset ?? 0}+${b.size ?? "all"}`;
    }
    const hit = this.#groups.get(key);
    if (hit !== undefined) {
      hit.frame = this.#frame;
      return hit.group;
    }
    const entries: GPUBindGroupEntry[] = [];
    for (const [binding, b] of bound.entries()) if (b !== undefined) entries.push({ binding, resource: isTexture(b) ? b.createView() : b });
    const group = this.#device.createBindGroup({ layout, entries });
    this.created++;
    if (this.#enabled) this.#groups.set(key, { group, frame: this.#frame });
    return group;
  }

  get size(): number {
    return this.#groups.size;
  }

  /** Forget every group (sleep, the renderer's end). */
  clear(): void {
    this.#groups.clear();
  }
}
