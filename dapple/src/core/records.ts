// Typed records from a key list, for TEA models keyed by id.

/** One entry per key, valued by `value(key)`. */
export function recordOf<K extends string, V>(keys: readonly K[], value: (key: K) => V): Record<K, V> {
  // eslint-disable-next-line no-restricted-syntax -- fromEntries widens keys to string; every key in K is present by construction
  return Object.fromEntries(keys.map((k) => [k, value(k)])) as Record<K, V>;
}

/** `T` with `undefined` taken out of every field's type; optional fields stay optional. */
export type Defined<T> = { [K in keyof T]: Exclude<T[K], undefined> };

/**
 * A copy of `options` without the fields set to `undefined`, so an explicit
 * `fontWeight: undefined` means what leaving it out means and a spread over
 * defaults keeps the default.
 */
export function defined<T extends object>(options: T): Defined<T> {
  // eslint-disable-next-line no-restricted-syntax -- fromEntries widens the keys; the entries kept are T's own, each with a value
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as Defined<T>;
}
