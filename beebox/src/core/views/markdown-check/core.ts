/**
 * Hand-rolled Markdown in box-authored views (`views/*.tsx`) is an error.
 *
 * Card text renders through `Markdown` from `beebox/view-widgets`, the app's
 * own renderer, so Markdoc tags, refs, images, and todos behave the same in a
 * box view as on the card's page (`plan:todos-ui`, Track 6). A view
 * that splits a body into paragraphs, strips `{% … %}` tags with a regex, or
 * brings its own Markdown library loses all of that without anyone noticing.
 *
 * A TypeScript-AST check (the compiler's syntax tree, not regexes over source) of three
 * rules. A view fails when it:
 *
 * 1. imports a Markdown library (`MARKDOWN_LIBRARIES`, any subpath, by
 *    `import`, `export … from`, `import()`, or `require()`);
 * 2. has the Markdoc delimiter `{%` in a string, template, or regex literal
 *    (backslashes are ignored in a regex, so `/\{%/` counts);
 * 3. reads a card's `body` anywhere except as the children of `<Markdown>`
 *    (imported from `beebox/view-widgets`, under any local name; the left of
 *    `??` and `!`/`as` wrappers pass through) or in a
 *    truthiness test: a condition, a `!`/`typeof` operand, the left of
 *    `&&`, any operand of `&&`/`||` that is itself a test, or an
 *    `=== / !== / == / !=` comparison with `undefined` or `null`; or as search
 *    text, lowercased or tested with `.includes()`, alone or joined to other
 *    text (`(card.title + " " + (card.body ?? "")).toLowerCase()`).
 *
 * What counts as a card's `body`: any `.body` or `["body"]` read, except on
 * `document` / `….document`; and any local bound by destructuring a `body`
 * property (`const { body } = card`, `({ body }) => …`), whose uses are then
 * held to the same rule.
 *
 * The hooks run it on a view and on any `.ts`/`.tsx` under `views/` (helpers
 * such as `views/lib/prose.tsx`), and it follows local relative imports
 * transitively (`../local-imports.ts`), so a helper a view imports is held to
 * the same three rules.
 *
 * Not caught: text assembled at run time (`"{" + "%"`, a computed key equal
 * to `"body"`), a regex that matches `{%` without writing it (`/[{]%/`), a
 * whole card handed to code the view reaches other than by a relative
 * import (a package, a path alias, a file outside the box), a destructured `body`
 * local shadowed by an unrelated variable of the same name (it is flagged
 * when it should not be), and Markdown libraries not on the list.
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";
import type * as TS from "../../../lib/typescript/syntax.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { fileSpecifiers, importedSpecifier, localImportClosure } from "../local-imports.js";
import { stringLiteralText } from "../literal-text.js";

type Ts = typeof TS;

/** The syntax module and the parser one check uses. */
interface Syntax {
  ts: Ts;
  parse: TS.Parse;
}

/** Package names (and families, with a trailing `-`) a view may not import. */
const MARKDOWN_LIBRARIES = [
  "marked", "remark", "remark-", "markdown-it", "markdown-it-", "showdown", "micromark", "micromark-",
  "react-markdown", "markdown-to-jsx", "commonmark", "snarkdown", "@mdx-js/", "@markdoc/markdoc",
];

const VIEW_MARKDOWN_MESSAGE =
  "Render card text with `Markdown` from `beebox/view-widgets`. If it lacks something this view needs, say so in `_config/feedback/`.";

export interface ViewMarkdownProblem {
  /** 1-based source line. */
  line: number;
  /** What was found, e.g. "imports `marked`". */
  what: string;
}

function isMarkdownLibrary(specifier: string): boolean {
  return MARKDOWN_LIBRARIES.some((name) => {
    if (name.endsWith("-") || name.endsWith("/")) return specifier.startsWith(name);
    return specifier === name || specifier.startsWith(`${name}/`);
  });
}

/** The literal text a string, template part, or regex node carries (a regex without its escapes); null for anything else. */
function literalText(ts: Ts, node: TS.Node): string | null {
  if (ts.isRegularExpressionLiteral(node)) return node.text.replaceAll("\\", "");
  return stringLiteralText(ts, node);
}

/** Local names `Markdown` is imported under from `beebox/view-widgets`. */
function markdownTagNames(ts: Ts, file: TS.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== "beebox/view-widgets") continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      if ((element.propertyName ?? element.name).text === "Markdown") names.add(element.name.text);
    }
  }
  return names;
}

/** Whether `node`'s parent passes its value through: parentheses, `!`, `as`, `satisfies`, or the left of `??`. */
function passesThrough(ts: Ts, node: TS.Node): boolean {
  const parent = node.parent;
  if (ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) return true;
  return ts.isBinaryExpression(parent) && parent.left === node && parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken;
}

/** Step out of wrappers that pass a value through. */
function outermost(ts: Ts, node: TS.Node): TS.Node {
  let current = node;
  while (passesThrough(ts, current)) current = current.parent;
  return current;
}

function isNullish(ts: Ts, node: TS.Expression): boolean {
  return node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === "undefined");
}

/** Whether `node`'s value is used only as a truth test. */
function isTest(ts: Ts, start: TS.Node): boolean {
  const node = outermost(ts, start);
  const parent = node.parent;
  if (ts.isConditionalExpression(parent)) return parent.condition === node;
  if (ts.isIfStatement(parent) || ts.isWhileStatement(parent) || ts.isDoStatement(parent)) return parent.expression === node;
  if (ts.isForStatement(parent)) return parent.condition === node;
  if (ts.isPrefixUnaryExpression(parent)) return parent.operator === ts.SyntaxKind.ExclamationToken;
  if (ts.isTypeOfExpression(parent)) return true;
  if (!ts.isBinaryExpression(parent)) return false;
  const op = parent.operatorToken.kind;
  if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) {
    return (op === ts.SyntaxKind.AmpersandAmpersandToken && parent.left === node) || isTest(ts, parent);
  }
  const comparisons = [
    ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
  ];
  if (!comparisons.includes(op)) return false;
  return isNullish(ts, parent.left === node ? parent.right : parent.left);
}

const LOWERCASE_METHODS = new Set(["toLowerCase", "toLocaleLowerCase"]);

/** Whether `node`'s value only feeds a search: lowercased, or tested with `.includes()`, after any joining to other text. */
function isSearchText(ts: Ts, start: TS.Node): boolean {
  const node = outermost(ts, start);
  const parent = node.parent;
  if (ts.isConditionalExpression(parent)) return parent.condition !== node && isSearchText(ts, parent);
  if (ts.isBinaryExpression(parent)) return parent.operatorToken.kind === ts.SyntaxKind.PlusToken && isSearchText(ts, parent);
  if (ts.isTemplateSpan(parent)) return isSearchText(ts, parent.parent);
  if (!ts.isPropertyAccessExpression(parent) || parent.expression !== node) return false;
  const call = parent.parent;
  if (!ts.isCallExpression(call) || call.expression !== parent) return false;
  return LOWERCASE_METHODS.has(parent.name.text) || parent.name.text === "includes";
}

/** Whether `node` is the children of a `<Markdown>` element (expression child, or `children=` attribute). */
function isMarkdownChildren({ ts, tagNames }: { ts: Ts; tagNames: Set<string> }, start: TS.Node): boolean {
  const node = outermost(ts, start);
  const expression = node.parent;
  if (!ts.isJsxExpression(expression)) return false;
  const holder = expression.parent;
  if (ts.isJsxElement(holder)) return tagNames.has(holder.openingElement.tagName.getText());
  if (ts.isJsxAttribute(holder) && holder.name.getText() === "children") {
    const element = holder.parent.parent;
    return (ts.isJsxOpeningElement(element) || ts.isJsxSelfClosingElement(element)) && tagNames.has(element.tagName.getText());
  }
  return false;
}

function isDocument(ts: Ts, node: TS.Expression): boolean {
  const target = ts.isPropertyAccessExpression(node) ? node.name : node;
  return ts.isIdentifier(target) && target.text === "document";
}

/** A `.body` / `["body"]` read (not an assignment target), on something other than `document`. */
function isBodyAccess(ts: Ts, node: TS.Node): boolean {
  const isAccess = (ts.isPropertyAccessExpression(node) && node.name.text === "body")
    || (ts.isElementAccessExpression(node) && ts.isStringLiteralLikeNode(node.argumentExpression) && node.argumentExpression.text === "body");
  if (!isAccess || isDocument(ts, node.expression)) return false;
  const outer = outermost(ts, node);
  const parent = outer.parent;
  return !(ts.isBinaryExpression(parent) && parent.left === outer && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken);
}

/** Locals bound by destructuring a `body` property (not from `document`). */
function destructuredBodyNames(ts: Ts, file: TS.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: TS.Node): void => {
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const key = node.propertyName ?? node.name;
      const declaration = node.parent.parent;
      const fromDocument = ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined && isDocument(ts, declaration.initializer);
      const local = node.name;
      if (key !== undefined && local !== undefined && ts.isIdentifier(key) && key.text === "body" && ts.isIdentifier(local) && !fromDocument) {
        names.add(local.text);
      }
    }
    node.forEachChild(visit);
  };
  visit(file);
  return names;
}

/** An identifier that reads a local (not a declaration, property name, or JSX attribute name). */
function isLocalRead(ts: Ts, node: TS.Identifier): boolean {
  const parent = node.parent;
  if (ts.isBindingElement(parent) || ts.isVariableDeclaration(parent) || ts.isParameterDeclaration(parent)) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isJsxAttribute(parent) || ts.isPropertySignatureDeclaration(parent) || ts.isImportSpecifier(parent)) return false;
  if (ts.isFunctionDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) return false;
  return true;
}

/** Every problem in one view's source. */
function findProblems({ ts, parse }: Syntax, source: string): ViewMarkdownProblem[] {
  const file = parse({ fileName: "view.tsx", sourceText: source });
  const tagNames = markdownTagNames(ts, file);
  const bodyLocals = destructuredBodyNames(ts, file);
  const problems: ViewMarkdownProblem[] = [];
  const report = (node: TS.Node, what: string): void => {
    problems.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, what });
  };
  const bodyUse = (node: TS.Node, what: string): void => {
    if (!isMarkdownChildren({ ts, tagNames }, node) && !isTest(ts, node) && !isSearchText(ts, node)) report(node, what);
  };
  const visit = (node: TS.Node): void => {
    const specifier = importedSpecifier(ts, node);
    if (specifier !== null && isMarkdownLibrary(specifier)) report(node, `imports \`${specifier}\``);
    if (literalText(ts, node)?.includes("{%") === true) report(node, "has the Markdoc delimiter `{%` in a literal");
    if (isBodyAccess(ts, node)) bodyUse(node, `reads \`${node.getText(file)}\` outside \`<Markdown>\``);
    if (ts.isIdentifier(node) && bodyLocals.has(node.text) && isLocalRead(ts, node)) {
      bodyUse(node, `uses \`${node.text}\` (a card's destructured \`body\`) outside \`<Markdown>\``);
    }
    node.forEachChild(visit);
  };
  visit(file);
  return problems;
}

/**
 * Loaded here, not at module scope: the CLI imports every command module
 * eagerly (see view-typecheck.ts), and the parser starts a TypeScript process.
 */
async function loadSyntax(): Promise<Ts> {
  return import("../../../lib/typescript/syntax.js");
}

/** Problems in a view's source text. */
export async function checkViewMarkdown(source: string): Promise<ViewMarkdownProblem[]> {
  const ts = await loadSyntax();
  const parser = ts.createParser();
  try {
    return findProblems({ ts, parse: parser.parse }, source);
  } finally {
    parser.close();
  }
}

/** One line per problem in the view and the local files it imports. */
async function problemLines(viewAbsPath: string, root: string): Promise<string[]> {
  const ts = await loadSyntax();
  const parser = ts.createParser();
  const syntax = { ts, parse: parser.parse };
  const lines: string[] = [];
  try {
    const files = await localImportClosure(viewAbsPath, { root, listSpecifiers: ({ source }) => fileSpecifiers(ts, parser.parse({ fileName: "view.tsx", sourceText: source })) });
    const realRoot = await fs.realpath(root);
    for (const [index, file] of files.entries()) {
      const where = index === 0 ? "" : `${path.relative(realRoot, file.path)} `;
      for (const p of findProblems(syntax, file.source)) lines.push(`  ${where}line ${String(p.line)}: ${p.what}`);
    }
  } finally {
    parser.close();
  }
  return lines;
}

/**
 * The edit-time error for a view file, or a helper under `views/` (absolute
 * path): null when it and every local file it imports (transitively, under
 * `root`) render card text only through `Markdown`, else the problems and the
 * rule. A helper's problems name its path relative to `root`. An unreadable
 * file is the compile check's concern and passes here. When the check itself
 * fails (the TypeScript process did not start or died), the error says so:
 * the hooks show this string to the agent, and a throw there would show
 * nothing.
 */
export async function lintViewMarkdown(viewAbsPath: string, { root }: { root: string }): Promise<string | null> {
  let lines: string[];
  try {
    lines = await problemLines(viewAbsPath, root);
  } catch (e) {
    return `The Markdown check could not run: ${errorMessage(e)}`;
  }
  if (lines.length === 0) return null;
  return viewMarkdownError(lines);
}

/** The problem lines under what is wrong, with the rule after them. */
export function viewMarkdownError(lines: readonly string[]): string {
  return ["View renders Markdown by hand:", ...lines, VIEW_MARKDOWN_MESSAGE].join("\n");
}
