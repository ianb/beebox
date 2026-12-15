// The browser runtime's model freeze: deep, between updates, for dev parity
// with the headless freeze. Returns the same reference it froze. A model
// mostly keeps the previous model's objects, so a subtree this freeze already froze
// whole is not walked again (`deep`). Only plain data counts as whole: an
// object with a getter (which can return a different object next time), one
// that reaches such an object, or one in a cycle is walked every time.

/** Objects frozen with everything under them, all plain data properties: nothing in them can change again. */
const deep = new WeakSet<object>();

/**
 * An own key's getter (`part` "get") or setter, or undefined for a data property: Annex B's `__lookupGetter__` or
 * `__lookupSetter__` from Object.prototype (so an object without that prototype is read too), which allocates no
 * descriptor; a descriptor where the engine lacks them.
 */
function lookup(part: "get" | "set"): (o: object, key: string) => unknown {
  const method: unknown = Reflect.get(Object.prototype, part === "get" ? "__lookupGetter__" : "__lookupSetter__");
  if (typeof method === "function") return (o, key) => method.call(o, key);
  return (o, key) => Object.getOwnPropertyDescriptor(o, key)?.[part];
}
const getterOf = lookup("get");
const setterOf = lookup("set");

/** Freeze `value` and what it reaches; true when it is whole plain data (and now in `deep`). */
function deepFreeze(value: unknown, seen: WeakSet<object>): boolean {
  if (value === null || typeof value !== "object") return true;
  if (deep.has(value)) return true;
  // A cycle back to an object still being walked (its own walk freezes it): nothing on the cycle counts as whole.
  if (seen.has(value)) return false;
  seen.add(value);
  let whole = true;
  // The enumerable own string keys, as Object.values walks them, every value read (getters included) before any
  // child is frozen, as Object.values reads them all first: a later getter may still write to an earlier child.
  // Accessors are found with `__lookupGetter__`/`__lookupSetter__` (an own key's own accessor, or none), not a
  // descriptor object per property: the map's model allocated 109 MB of descriptors per pan (plan:dapple-memory, Track 14).
  const children: unknown[] = [];
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(value, key)) continue;
    const get = getterOf(value, key);
    const set = setterOf(value, key);
    if (get !== undefined || set !== undefined) whole = false;
    // A data property's value; a getter's answer; a setter alone reads as undefined.
    children.push(typeof get === "function" ? Reflect.apply(get, value, []) : set === undefined ? Reflect.get(value, key) : undefined);
  }
  for (const child of children) if (!deepFreeze(child, seen)) whole = false;
  Object.freeze(value);
  if (whole) deep.add(value);
  return whole;
}

export function frozen(value: unknown): unknown {
  deepFreeze(value, new WeakSet());
  return value;
}
