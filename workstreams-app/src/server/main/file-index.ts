// Every path the browser can open, for quick-open and the sidebar
// (plan:general-browser, Track 3).
//
// This is the affordance that has to survive the consolidation. Replacing five
// reading surfaces with one is only an improvement if finding things gets
// EASIER; a browser without quick-open would trade five surfaces for one worse
// one, which is the opposite of the complaint it answers.
//
// The listing rule is ported from the retired /dev/docs browser rather than
// reinvented, including its deliberate exception: `.gitignore`
// keeps node_modules and build output out, and then IGNORED markdown under
// `scratch/` is re-admitted, because "scratch/ is exactly where agents leave
// deliverable orientation docs the boxholder wants to browse". What changes is
// the scope — every file, not only `.md`.

import fs from "node:fs/promises";
import path from "node:path";

import { execa } from "execa";

import { kindForPath } from "../document-read.js";
import type { DocumentKind } from "../../shared/documents.js";
import { documentLifecycle, planStatusFromSource, type DocumentLifecycle } from "../../../../beebox/src/dev/doc-graph-data/document-lifecycle.js";

export interface IndexedPath {
  relPath: string;
  kind: DocumentKind;
  lifecycle: DocumentLifecycle | null;
}

function splitLines(stdout: string): string[] {
  return stdout.split("\n").filter((line) => line !== "");
}

/**
 * Tracked plus untracked-but-not-ignored, which is what the developer thinks of
 * as "the files in this checkout". `--exclude-standard` is what keeps this from
 * being a hundred thousand node_modules entries.
 */
async function listedByGit(root: string): Promise<string[]> {
  const { stdout } = await execa(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: root },
  );
  return splitLines(stdout);
}

/**
 * The one deliberate exception to `.gitignore`. Scoped to `scratch/` and to
 * markdown so a stray build artifact cannot ride in with it — the same
 * narrowness the doc browser uses.
 */
async function scratchMarkdown(root: string): Promise<string[]> {
  try {
    const { stdout } = await execa(
      "git",
      ["ls-files", "--others", "--ignored", "--exclude-standard", "scratch/*.md", "scratch/**/*.md"],
      { cwd: root },
    );
    return splitLines(stdout);
  } catch (_e) {
    // No scratch/, or a git that would not answer. Not having scratch notes is
    // an ordinary state, not a failure worth surfacing.
    return [];
  }
}

/** Every browsable path in one checkout, sorted, deduplicated. */
export async function listBrowsablePaths(root: string): Promise<IndexedPath[]> {
  const [listed, scratch] = await Promise.all([listedByGit(root), scratchMarkdown(root)]);
  return Promise.all([...new Set([...listed, ...scratch])]
    .toSorted()
    .map(async (relPath) => {
      const lifecycle = documentLifecycle(relPath, null);
      if (lifecycle === null || lifecycle.status !== null || lifecycle.role === "reference" || lifecycle.role === "report" || lifecycle.role === "design-rationale") {
        return { relPath, kind: kindForPath(relPath), lifecycle };
      }
      // A scratch file can disappear while the index is being assembled; keep it
      // browsable with an unknown status until the next refresh drops the path.
      const source = await fs.readFile(path.join(root, relPath), "utf8").catch(() => "");
      return { relPath, kind: kindForPath(relPath), lifecycle: documentLifecycle(relPath, planStatusFromSource(source)) };
    }));
}
