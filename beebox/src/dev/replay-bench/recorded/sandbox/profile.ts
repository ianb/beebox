/**
 * The macOS sandbox profile a recorded run lives in, as text for
 * `sandbox-exec`. It starts from "deny everything" and names what a run needs:
 * the system and the tools it executes, the engine, and its own directory.
 * The kernel applies it to every process the run starts.
 *
 * The run cannot ask another process to act for it: the Mach services that
 * open apps, run scripts, submit jobs or read the keychain are not listed.
 * Names are not looked up either; the only network address is the local proxy
 * (`proxy.ts`), which holds the list of allowed hosts.
 *
 * Paths must be real paths. The kernel compares the path after links are
 * followed, so a link inside an allowed directory opens nothing new.
 */

import * as path from "node:path";

export interface SandboxPaths {
  /** The run's own directory: its box, home, temporary files and results. The only place it can write. */
  runDir: string;
  /** The person's real home directory. */
  home: string;
  /** The repository checkout whose engine runs. */
  engineRoot: string;
  /** The Node installation, the directory above `bin/node`. */
  nodeRoot: string;
  /** Claude Code's machine-wide temporary directory, `/private/tmp/claude-<uid>`. */
  claudeTemp: string;
}

/** System directories that hold programs, libraries and settings, and nobody's personal data. */
const SYSTEM_READS = [
  "/System", "/usr", "/bin", "/sbin", "/dev", "/private/etc", "/Library/Apple", "/Library/Developer",
  "/private/var/db/dyld", "/private/var/db/timezone", "/private/var/select",
  "/opt/homebrew/bin", "/opt/homebrew/Cellar", "/opt/homebrew/opt", "/opt/homebrew/lib", "/opt/homebrew/share",
  "/opt/homebrew/etc/openssl@3", "/opt/homebrew/etc/ca-certificates", "/opt/homebrew/etc/gitconfig",
];

/** Under the engine's checkout, but not the engine: private queues, scratch work, deploy targets. */
const ENGINE_DENIED = ["private-issues", "exhibits", "scratch", "beebox/.env", "beebox/deploy", "beebox/src/dev/reports", "beebox/.codex-test-home"];

/** Private places in the home directory. No rule allows them; these rules keep a later, wider rule from opening them. */
const HOME_DENIED = [
  "src/boxes", "src/box-worktrees", "src/box-backups", "src/replay-data", "src/private-issues-worktrees", "src/beebox-private-issues",
  "Library", "Documents", "Desktop", "Downloads", "Pictures", "Movies", "Music",
  ".ssh", ".config", ".bbx-auth.json", ".bbx-session-secret", ".claude", ".claude.json", ".codex", ".local/share/beebox/codex-home",
  ".aws", ".gnupg", ".netrc", ".npmrc", ".git-credentials",
];

/** Looking up a user name, and change notices. */
const MACH_SERVICES = ["com.apple.system.opendirectoryd.libinfo", "com.apple.system.notification_center"];

const DEVICES = ["/dev/null", "/dev/zero", "/dev/tty", "/dev/dtracehelper", "/dev/random", "/dev/urandom"];

class SandboxPathError extends Error {
  constructor(value: string, reason: string) {
    super(`A sandbox path ${reason}: ${value}`);
    this.name = "SandboxPathError";
  }
}

function quoted(value: string): string {
  if (!path.isAbsolute(value) || path.normalize(value) !== value) throw new SandboxPathError(value, "must be absolute and normal");
  if (/[\n"\\]/.test(value)) throw new SandboxPathError(value, "holds a quote, a backslash or a line break");
  return `"${value}"`;
}

function subpaths(paths: string[]): string {
  return paths.map((item) => `(subpath ${quoted(item)})`).join(" ");
}

/** Every directory above `paths`. A program that resolves its own path asks for their details, not their contents. */
function ancestors(paths: string[]): string[] {
  const found = new Set<string>(["/"]);
  for (const item of paths) {
    for (let dir = path.dirname(item); dir !== "/"; dir = path.dirname(dir)) found.add(dir);
  }
  return [...found].toSorted();
}

function isInside(inner: string, outer: string): boolean {
  return inner === outer || inner.startsWith(`${outer}/`);
}

/**
 * Where Claude Code puts a session's temporary files: under one directory
 * shared by every session of this user, in a folder named after the working
 * directory. The run gets the folders named after its own directory. It can
 * also list the shared directory, because Claude Code opens it at startup, so
 * the names of other sessions' folders show and their contents do not.
 */
export function claudeRunTemp({ runDir, claudeTemp }: Pick<SandboxPaths, "runDir" | "claudeTemp">): string {
  return path.join(claudeTemp, runDir.replace(/[^\dA-Za-z]/g, "-"));
}

function escapedForRegex(text: string): string {
  return text.replace(/[$()*+.?[\]^{|}]/g, String.raw`\$&`);
}

/** The profile's text. `proxyPort` is the local port of the allow-list proxy. */
export function sandboxProfile({ runDir, home, engineRoot, nodeRoot, claudeTemp }: SandboxPaths, { proxyPort }: { proxyPort: number }): string {
  const homeDenied = HOME_DENIED.map((item) => path.join(home, item));
  // The private rules come last and win, so a run directory inside one of them could not even start.
  const buried = homeDenied.find((item) => isInside(runDir, item));
  if (buried !== undefined || isInside(home, runDir) || isInside(engineRoot, runDir)) throw new SandboxPathError(runDir, "cannot be the run's directory");
  const reads = [...SYSTEM_READS, engineRoot, nodeRoot, runDir];
  return [
    "(version 1)",
    "(deny default)",
    "(allow process-exec process-fork)",
    "(allow signal process-info* (target same-sandbox))",
    "(allow sysctl-read)",
    "(allow ipc-posix-sem)",
    `(allow mach-lookup ${MACH_SERVICES.map((name) => `(global-name "${name}")`).join(" ")})`,
    `(allow file-read* (literal "/") ${subpaths(reads)})`,
    `(allow file-read-metadata ${ancestors([...reads, "/tmp/x", "/var/x", "/etc/x"]).map((dir) => `(literal ${quoted(dir)})`).join(" ")} (literal "/tmp") (literal "/var") (literal "/etc"))`,
    `(allow file-read* (literal ${quoted(claudeTemp)}))`,
    `(allow file-read* file-write* (regex #"^${escapedForRegex(claudeRunTemp({ runDir, claudeTemp }))}(-|$)"))`,
    `(allow file-write* file-ioctl ${DEVICES.map((device) => `(literal "${device}")`).join(" ")})`,
    `(allow file-write* ${subpaths([runDir])})`,
    `(allow network-outbound (remote ip "localhost:${String(proxyPort)}"))`,
    `(allow network-bind network-inbound network-outbound ${subpaths([runDir])})`,
    `(deny file-read* file-write* ${subpaths([...ENGINE_DENIED.map((item) => path.join(engineRoot, item)), ...homeDenied])})`,
    "",
  ].join("\n");
}
