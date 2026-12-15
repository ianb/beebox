/** Signed area of a closed polygon given as flat x, y pairs. */
export function ringArea(r: readonly number[]): number {
  let a = 0;
  for (let i = 0; i + 1 < r.length; i += 2) {
    const j = (i + 2) % r.length;
    a += (r[i] ?? 0) * (r[j + 1] ?? 0) - (r[j] ?? 0) * (r[i + 1] ?? 0);
  }
  return a / 2;
}
