// The browser runtime's model freeze: deep, between frames, for dev parity
// with the headless freeze. Returns the same reference it froze. A model
// mostly keeps last frame's objects, so a subtree this freeze already froze
// whole is not walked again (`deep`). Only plain data counts as whole: an
// object with a getter (which can return a different object next time), one
// that reaches such an object, or one in a cycle is walked every time.

/** Objects frozen with everything under them, all plain data properties: nothing in them can change again. */
const deep = new WeakSet<object>();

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
  const children: unknown[] = [];
  for (const key of Object.keys(value)) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (d === undefined) continue;
    if (d.get !== undefined || d.set !== undefined) whole = false;
    children.push(d.get === undefined ? d.value : Reflect.apply(d.get, value, []));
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
