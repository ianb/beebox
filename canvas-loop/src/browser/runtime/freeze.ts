// The browser runtime's model freeze: deep, between frames, for dev parity
// with the headless freeze. Returns the same reference it froze. A model
// mostly keeps last frame's objects, so a subtree this freeze already froze
// whole is not walked again (`deep`); an object the sketch froze itself is,
// since its children may not be frozen.

/** Objects frozen with everything under them: nothing in them can change again. */
const deep = new WeakSet<object>();

function deepFreeze(value: unknown, seen: WeakSet<object>): void {
  if (value === null || typeof value !== "object") return;
  if (seen.has(value) || deep.has(value)) return;
  seen.add(value);
  // eslint-disable-next-line no-restricted-syntax -- parse boundary: Object.values on an opaque Model returns any[]
  for (const child of Object.values(value) as unknown[]) deepFreeze(child, seen);
  Object.freeze(value);
  deep.add(value);
}

export function frozen(value: unknown): unknown {
  deepFreeze(value, new WeakSet());
  return value;
}
