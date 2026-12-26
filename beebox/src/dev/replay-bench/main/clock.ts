/**
 * The shell's clock for one run. `BBX_TIME` moves Bee Box to the case's day, and
 * an agent that runs `date` or `git commit` would still meet the real one: a
 * model that saw both wrote about the difference. These two commands go first
 * on the run's PATH. Other programs that read the clock still see the real one.
 */

import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function dateScript(seconds: number): string {
  const at = process.platform === "darwin" ? `-r ${String(seconds)}` : `-d @${String(seconds)}`;
  return `#!/bin/sh
# A call that names its own time, or parses one, needs no help.
for word in "$@"; do
  case "$word" in -r*|-d*|-f*|-jf*|-juf*|-ujf*|--date*|--reference*) exec /bin/date "$@";; esac
done
exec /bin/date ${at} "$@"
`;
}

function gitScript(seconds: number, realGit: string): string {
  // The last variable is what git itself takes as "now" for a date such as "2 days ago".
  return `#!/bin/sh
export GIT_AUTHOR_DATE="\${GIT_AUTHOR_DATE:-${String(seconds)} +0000}" GIT_COMMITTER_DATE="\${GIT_COMMITTER_DATE:-${String(seconds)} +0000}" GIT_TEST_DATE_NOW=${String(seconds)}
exec "${realGit}" "$@"
`;
}

/** Write `date` and `git` into `dir`, both set to `at` (ISO with offset). */
export async function writeClock(dir: string, at: string): Promise<void> {
  const seconds = Math.floor(Date.parse(at) / 1000);
  const realGit = (await execFileAsync("/usr/bin/which", ["git"])).stdout.trim();
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "date"), dateScript(seconds), { mode: 0o755 });
  await writeFile(join(dir, "git"), gitScript(seconds, realGit), { mode: 0o755 });
}
