// The browser runtime's model freeze: deep, between frames, for dev parity
// with the headless freeze. Returns the same reference it froze.

function deepFreeze(value: unknown, seen: WeakSet<object>): void {
  if (value === null || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  // eslint-disable-next-line no-restricted-syntax -- parse boundary: Object.values on an opaque Model returns any[]
  for (const child of Object.values(value) as unknown[]) deepFreeze(child, seen);
  Object.freeze(value);
}

export function frozen(value: unknown): unknown {
  deepFreeze(value, new WeakSet());
  return value;
}
