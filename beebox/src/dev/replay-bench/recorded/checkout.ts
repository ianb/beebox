/**
 * Makes the box a recorded case starts from: the fetched repository at the
 * case's revision, with no remote, no later commit and no way to search the
 * web. Runs outside the sandbox, since a run cannot read the fetched data.
 *
 * History starts in August 2026. The whole history of a box can hold hundreds
 * of thousands of commits, and unpacking it took minutes for each copy.
 */

import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { errnoCode } from "../../../shared/error-guards.js";
import type { CaseFile } from "./case-file.js";
import { WEB_TOOLS } from "./sandbox/core.js";

const execFileAsync = promisify(execFile);
const HISTORY_SINCE = "2026-08-01T00:00:00Z";

class LinkedSettingsError extends Error {
  constructor(name: string) {
    super(`The recorded box's ${name} is a link; writing through it could change a file outside the copy`);
    this.name = "LinkedSettingsError";
  }
}

const settingsSchema = z.looseObject({ permissions: z.looseObject({ deny: z.array(z.string()).optional() }).optional() });

/** Claude's web tools run on its provider's servers, out of the proxy's sight, so the box's settings refuse them. */
export async function denyWebTools(boxRoot: string): Promise<void> {
  const file = path.join(boxRoot, ".claude/settings.json");
  for (const name of [".claude", ".claude/settings.json"]) {
    const linked = await fs.lstat(path.join(boxRoot, name)).then((stat) => stat.isSymbolicLink(), (_e: unknown) => false /* ignore: a box may have neither */);
    if (linked) throw new LinkedSettingsError(name);
  }
  const text = await fs.readFile(file, "utf8").catch((error: unknown) => {
    if (errnoCode(error) === "ENOENT") return "{}";
    throw error;
  });
  const settings = settingsSchema.parse(JSON.parse(text));
  const deny = [...new Set([...(settings.permissions?.deny ?? []), ...WEB_TOOLS])];
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify({ ...settings, permissions: { ...settings.permissions, deny } }, null, 2)}\n`);
}

/**
 * Check the case's box out into `boxRoot`, which must not exist yet. The caller
 * then runs `bbx engine init` there, inside the sandbox, to link the engine.
 */
export async function checkoutRecordedBox({ box }: Pick<CaseFile, "box">, { boxRoot, dataDir }: { boxRoot: string; dataDir: string }): Promise<void> {
  await fs.mkdir(boxRoot);
  const git = (args: string[]): Promise<unknown> => execFileAsync("git", ["-C", boxRoot, ...args], { maxBuffer: 64 * 1024 * 1024 });
  await git(["init", "-q", "-b", "main"]);
  await git(["fetch", "-q", "--no-tags", `--shallow-since=${HISTORY_SINCE}`, `file://${path.join(dataDir, "raw", box.name, "box.git")}`, box.revision]);
  await git(["reset", "-q", "--hard", box.revision]);
  // It holds the path the commits came from.
  await fs.rm(path.join(boxRoot, ".git/FETCH_HEAD"));
  await denyWebTools(boxRoot);
}
