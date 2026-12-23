/**
 * Repeated code across files, found locally: names and literals are replaced by
 * placeholders, so a copy with renamed variables still matches. A result is a
 * lead for a reader, not a duplicate.
 */
const TOKEN = /\/\/[^\n]*|\/\*[\S\s]*?\*\/|"(?:[^\n"\\]|\\.)*"|'(?:[^\n'\\]|\\.)*'|`(?:[^\\`]|\\.)*`|[$A-Z_a-z][\w$]*|\d[\w.]*|\s+|[^\s\w]/g;
const KEYWORDS = new Set(
  "async await break case catch class const continue default delete do else export extends finally for function if import in instanceof interface let new null of return switch throw true false try type typeof undefined while yield".split(" "),
);
const WINDOW = 45;

interface Token {
  text: string;
  line: number;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  for (const [text] of source.matchAll(TOKEN)) {
    const first = text[0] ?? "";
    if (/[$A-Z_a-z]/.test(first)) tokens.push({ text: KEYWORDS.has(text) ? text : "N", line });
    else if (/[\d"'`]/.test(first)) tokens.push({ text: "L", line });
    else if (!/\s/.test(first) && !/^\/[*/]/.test(text)) tokens.push({ text, line });
    line += text.split("\n").length - 1;
  }
  return tokens;
}

export interface Clone {
  a: { path: string; lines: [number, number] };
  b: { path: string; lines: [number, number] };
  tokens: number;
}

interface Site {
  path: string;
  index: number;
}

/** Import blocks look alike everywhere; skip up to the last top-level import. */
function bodyStart(source: string): number {
  const last = [...source.matchAll(/^import [\S\s]*?;$/gm)].at(-1);
  return last === undefined ? 0 : last.index + last[0].length;
}

export function findClones(sources: Map<string, string>): Clone[] {
  const tokens = new Map<string, Token[]>();
  const sites = new Map<string, Site[]>();
  for (const [path, source] of sources) {
    const start = bodyStart(source);
    const list = tokenize(`${source.slice(0, start).replaceAll(/[^\n]/g, " ")}${source.slice(start)}`);
    tokens.set(path, list);
    for (let index = 0; index + WINDOW <= list.length; index++) {
      const key = list.slice(index, index + WINDOW).map((token) => token.text).join(" ");
      const found = sites.get(key);
      if (found === undefined) sites.set(key, [{ path, index }]);
      else found.push({ path, index });
    }
  }
  const covered = new Set<string>();
  const clones: Clone[] = [];
  for (const group of sites.values()) {
    // A window at many sites is an idiom (a literal table, a JSX shape).
    if (group.length < 2 || group.length > 12) continue;
    for (const [i, a] of group.entries()) {
      for (const b of group.slice(i + 1)) {
        if (a.path === b.path) continue;
        const key = `${a.path}|${b.path}|${String(a.index - b.index)}|${String(Math.floor(a.index / WINDOW))}`;
        if (covered.has(key)) continue;
        clones.push(extend({ a, b, tokens, covered }));
      }
    }
  }
  return clones.toSorted((x, y) => y.tokens - x.tokens);
}

function extend(params: { a: Site; b: Site; tokens: Map<string, Token[]>; covered: Set<string> }): Clone {
  const { a, b, covered } = params;
  const left = params.tokens.get(a.path) ?? [];
  const right = params.tokens.get(b.path) ?? [];
  let length = 0;
  while (left[a.index + length] !== undefined && left[a.index + length]?.text === right[b.index + length]?.text) length++;
  const offset = String(a.index - b.index);
  for (let at = a.index; at < a.index + length; at++) {
    covered.add(`${a.path}|${b.path}|${offset}|${String(Math.floor(at / WINDOW))}`);
  }
  const range = (list: Token[], start: number): [number, number] => [
    list[start]?.line ?? 0,
    list[start + length - 1]?.line ?? 0,
  ];
  return { a: { path: a.path, lines: range(left, a.index) }, b: { path: b.path, lines: range(right, b.index) }, tokens: length };
}
