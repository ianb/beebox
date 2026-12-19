// File classification shared by bin/project-size.ts and
// dev/devprocess-talk/size-history.ts, so the size report and its weekly
// history count the same files as code.

export const CODE_EXTENSIONS: ReadonlySet<string> = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".swift", ".css", ".sh", ".html", ".py"]);
export const LOCKFILES: ReadonlySet<string> = new Set(["pnpm-lock.yaml", "package-lock.json"]);
