/**
 * The lines a patch adds, by path and new line number, for checks that judge
 * only what a commit introduces (`bin/american-spelling.ts check` and
 * `bin/commit-blocklist-check.ts`).
 *
 * The patch must come from `git diff` with `--src-prefix=a/ --dst-prefix=b/`
 * and `-c core.quotePath=false`, so headers parse the same whatever the
 * user's diff settings. File headers are read only between hunks, using the
 * hunk's line counts, so an added line that starts with `++` is content.
 * A file whose new side is a symlink (mode 120000) or a submodule (160000)
 * adds no text lines, unless the caller asks for `linkContent`.
 */

export interface AddedLine {
  path: string;
  line: number;
  text: string;
}

const ESCAPES: Readonly<Record<string, string>> = { a: "\u0007", b: "\b", t: "\t", n: "\n", v: "\v", f: "\f", r: "\r", '"': '"', "\\": "\\" };

/** A path as `git diff` prints it: bare, or C-quoted with octal UTF-8 bytes (`"b/sp\303\251c"`). */
export function decodeGitPath(raw: string): string {
  if (!raw.startsWith('"') || !raw.endsWith('"')) return raw;
  const bytes: number[] = [];
  const body = raw.slice(1, -1);
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i] ?? "";
    if (ch !== "\\") {
      bytes.push(...Buffer.from(ch, "utf8"));
      continue;
    }
    const octal = /^[0-7]{3}/u.exec(body.slice(i + 1))?.[0];
    if (octal !== undefined) {
      bytes.push(Number.parseInt(octal, 8));
      i += 3;
    } else {
      const next = body[i + 1] ?? "";
      bytes.push(...Buffer.from(ESCAPES[next] ?? next, "utf8"));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function newSidePath(header: string): string | null {
  // Git ends a bare path that has a space with a tab; a tab inside a path is quoted.
  const raw = header.slice(4).replace(/\t$/u, "");
  if (raw === "/dev/null") return null;
  const path = decodeGitPath(raw);
  return path.startsWith("b/") ? path.slice(2) : path;
}

const HUNK = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;

/** Every added line of a unified diff. `linkContent` includes symlink targets and submodule commits. */
export function parseAddedLines(patch: string, options?: { linkContent: boolean }): AddedLine[] {
  const linkContent = options?.linkContent ?? false;
  const added: AddedLine[] = [];
  let path: string | null = null;
  let textFile = true;
  let oldLeft = 0;
  let newLeft = 0;
  let next = 0;
  for (const line of patch.split("\n")) {
    if (oldLeft > 0 || newLeft > 0) {
      if (line.startsWith("\\")) continue; // "\ No newline at end of file"
      const kind = line[0];
      if (kind === "+" || kind === " ") {
        if (kind === "+" && path !== null && textFile) added.push({ path, line: next, text: line.slice(1) });
        next += 1;
        newLeft -= 1;
      }
      if (kind === "-" || kind === " ") oldLeft -= 1;
      continue;
    }
    if (line.startsWith("diff --git ")) {
      path = null;
      textFile = true;
    } else if (/^(?:new file mode|new mode) 1[26]0000$/u.test(line)) {
      textFile = linkContent;
    } else if (line.startsWith("+++ ")) {
      path = newSidePath(line);
    } else {
      const hunk = HUNK.exec(line);
      if (hunk !== null) {
        oldLeft = Number(hunk[1] ?? "1");
        next = Number(hunk[2]);
        newLeft = Number(hunk[3] ?? "1");
      }
    }
  }
  return added;
}

/**
 * In a merge, the lines new against every parent: those the HEAD diff adds
 * that each other parent's diff also adds (counted per path and text). A line
 * either side already had is that side's, not the resolution's.
 */
export function newAgainstEveryParent(head: AddedLine[], others: AddedLine[][]): AddedLine[] {
  const counts = others.map((lines) => {
    const m = new Map<string, number>();
    for (const l of lines) m.set(`${l.path}\0${l.text}`, (m.get(`${l.path}\0${l.text}`) ?? 0) + 1);
    return m;
  });
  return head.filter((l) => {
    const key = `${l.path}\0${l.text}`;
    if (!counts.every((m) => (m.get(key) ?? 0) > 0)) return false;
    for (const m of counts) m.set(key, (m.get(key) ?? 0) - 1);
    return true;
  });
}
