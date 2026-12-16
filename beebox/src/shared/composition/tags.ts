/**
 * The doc card's composition vocabulary (`plan:composition-editor`):
 * two tags valid only in a doc body (`CardSchemaConfig.markdocTags` on the
 * doc schema).
 *
 *  - `composition` — block only, no attributes. Marks the one region of the
 *    body that is the person's piece of writing. Renders `CompositionBlock`.
 *  - `editorial` — the agent's words inside a composition, by `kind`
 *    (`joiner`, `gap`, `note`, `check`, `edit`). `check` wraps the person's
 *    own text that the agent doubts; its optional `note` says why. `edit`
 *    wraps the person's words the agent proposes to cut, or to replace with
 *    its `with` (`plan:composition-suggested-edits`). Inline or block, split
 *    by `node.inline` like `quote`.
 */
import Markdoc from "@markdoc/markdoc";
import type { Node, Schema } from "@markdoc/markdoc";

// eslint-disable-next-line import-x/no-named-as-default-member -- named import fails under Node ESM; default-member access is the runtime-correct form for this CJS module
const { Tag } = Markdoc;

export const EDITORIAL_KINDS = ["joiner", "gap", "note", "check", "edit"] as const;

// One `name=value` attribute: a quoted string (Markdoc's escapes) or a bare value.
const ATTR = /([A-Z_a-z][\w-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s"%/]+))/g;
const ESCAPES: Readonly<Record<string, string>> = { '"': '"', "\\": "\\", n: "\n", r: "\r", t: "\t" };

/** A quoted attribute value as Markdoc reads it: `\"`, `\\`, `\n`, `\r`, `\t` unescaped. */
function unescapeValue(raw: string): string {
  return raw.replaceAll(/\\(.)/g, (whole, c: string) => ESCAPES[c] ?? whole);
}

/**
 * An attribute in a tag's raw attribute text: its unescaped string, `null`
 * when absent, or `{ bare }` when it is there without quotes (Markdoc reads
 * that as a number, boolean, or variable, never a string). Attributes are
 * read in order, so `with=` inside another attribute's quoted value is text;
 * a repeated attribute's last value wins, as in Markdoc.
 */
export function rawTagAttr(attrs: string, name: string): string | { bare: string } | null {
  // Markdoc keeps the last of a repeated attribute.
  const match = [...attrs.matchAll(ATTR)].findLast((m) => m[1] === name);
  if (match === undefined) return null;
  const quoted = match[2];
  return quoted === undefined ? { bare: match[3] ?? "" } : unescapeValue(quoted);
}

/** A `kind`, `note`, or `with` attribute's string value in a tag's raw attribute text, or `null`. */
export function tagAttr(attrs: string, name: "kind" | "note" | "with"): string | null {
  const value = rawTagAttr(attrs, name);
  return typeof value === "string" ? value : null;
}

/**
 * What is wrong with an editorial mark's shape, or `null`. Card lint (the
 * schema's `validate`) and the compose editor's scan (`scanMarks`) both ask,
 * since Markdoc's parse does not run schema validation. `with` is `undefined`
 * when absent; anything but a string there is wrong.
 */
export function editorialProblem({ kind, with: replacement, empty, nested }: { kind: string; with: unknown; empty: boolean; nested: boolean }): string | null {
  if (kind !== "edit" && replacement !== undefined) return `Only an edit has a \`with\`: remove it from this ${kind}, or make the mark kind="edit"`;
  if (nested) return "An edit cannot hold another mark or sit inside one";
  if (kind !== "edit") return null;
  if (replacement !== undefined && typeof replacement !== "string") return 'An edit\'s `with` is quoted text: with="…"';
  if (typeof replacement === "string" && replacement.includes("{%")) return "An edit's `with` cannot hold a tag";
  // An HTML comment opener would hide the text after the edit once applied.
  if (typeof replacement === "string" && replacement.includes("<!--")) return "An edit's `with` cannot hold an HTML comment";
  return empty ? "An edit wraps the person's words it changes: put them between its opening and closing tags" : null;
}
const composition: Schema = {
  validate(node) {
    if (!node.inline) return [];
    return [{
      id: "composition-inline",
      level: "error",
      message: "A composition is a block: put {% composition %} and {% /composition %} each on its own line",
    }];
  },
  transform(node, config) {
    return new Tag("CompositionBlock", {}, node.transformChildren(config));
  },
};

function hasTag(node: Node, test: (tag: Node) => boolean): boolean {
  for (const child of node.walk()) if (child.type === "tag" && test(child)) return true;
  return false;
}

const editorial: Schema = {
  attributes: {
    kind: { type: String, required: true, matches: [...EDITORIAL_KINDS] },
    note: { type: String },
    with: { type: String },
  },
  validate(node) {
    const kind = String(node.attributes["kind"] ?? "");
    const nested = kind === "edit"
      ? hasTag(node, (tag) => tag.tag === "editorial" || tag.tag === "source")
      : hasTag(node, (tag) => tag.tag === "editorial" && tag.attributes["kind"] === "edit");
    const problem = editorialProblem({ kind, with: node.attributes["with"], empty: node.children.length === 0, nested });
    return problem === null ? [] : [{ id: "editorial-edit-shape", level: "error", message: problem }];
  },
  transform(node, config) {
    return new Tag(
      node.inline ? "EditorialInline" : "EditorialBlock",
      node.transformAttributes(config),
      node.transformChildren(config),
    );
  },
};

export const compositionTags: Readonly<Record<string, Schema>> = { composition, editorial };
