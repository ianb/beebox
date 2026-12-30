/** Lists that a view or a trick exports, read from its source without running it. */

/**
 * Exports read from source, as a whole list written in place: the two a claim
 * is made of, and the `views` a trick lets run it (`routes/view-trick/gate.ts`). A
 * `["recipe"].slice(1)` is not one, on one line or two.
 */
const LIST_EXPORTS = {
  rendersCardTypes: /^[\t ]*export\s+const\s+rendersCardTypes\s*(?::[^\n=]+)?=\s*\[([^\]]*)](?:\s*as\s+const)?[\t ]*(?:;|$(?!\s*[(.?[]))/m,
  modes: /^[\t ]*export\s+const\s+modes\s*(?::[^\n=]+)?=\s*\[([^\]]*)](?:\s*as\s+const)?[\t ]*(?:;|$(?!\s*[(.?[]))/m,
  views: /^export\s+const\s+views\s*(?::[^\n=]+)?=\s*\[([^\]]*)](?:\s*as\s+const)?[\t ]*(?:;|$(?!\s*[(.?[]))/m,
};

/**
 * The value of a top-level `export const <name> = ["a", "b"]` in source that
 * need not parse. Null for anything but a list of plain string literals: a
 * guess at a computed list could hand the view another view's cards.
 */
export function readLiteralListExport(source: string, name: keyof typeof LIST_EXPORTS): string[] | null {
  const body = LIST_EXPORTS[name].exec(source)?.[1];
  if (body === undefined) return null;
  const items = body.split(",").map((item) => item.trim());
  if (items.at(-1) === "") items.pop();
  const values: string[] = [];
  for (const item of items) {
    const literal = /^(["'])([^"'\\]*)\1$/.exec(item)?.[2];
    if (literal === undefined) return null;
    values.push(literal);
  }
  return values;
}
