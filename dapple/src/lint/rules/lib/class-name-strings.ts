import type { Rule } from "eslint";
import type * as ESTree from "estree";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** JSX nodes are not in `estree`; this narrows to a node ESLint can report on. */
function isNode(value: unknown): value is ESTree.Node {
  return isRecord(value) && typeof value.type === "string";
}

/** Drop Tailwind variant prefixes (`md:`, `hover:`), keeping the utility. */
export function utility(token: string): string {
  return token.slice(token.lastIndexOf(":") + 1);
}

/** Visit each string or template fragment anywhere inside a JSX className value. */
export function classNameStrings(report: (node: ESTree.Node, text: string) => void): Rule.RuleListener {
  function visit(node: unknown): void {
    if (!isNode(node)) return;
    if (node.type === "Literal" && typeof node.value === "string") report(node, node.value);
    else if (node.type === "TemplateElement" && typeof node.value.cooked === "string")
      report(node, node.value.cooked);
    for (const [key, value] of Object.entries(node)) {
      if (key === "parent") continue;
      if (Array.isArray(value)) for (const child of value) visit(child);
      else visit(value);
    }
  }

  return {
    JSXAttribute(node: unknown) {
      if (!isRecord(node) || !isRecord(node.name) || node.name.name !== "className") return;
      visit(node.value);
    },
  };
}
