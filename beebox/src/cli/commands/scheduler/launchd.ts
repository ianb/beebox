/**
 * The scheduler's launchd plist: writing one, and telling whether the installed
 * one still runs what this CLI would install. A plist outlives the CLI that
 * wrote it: after `scheduler start` moved under `bbx engine`, an old plist made
 * launchd restart a failing command for six weeks while `status` said "loaded".
 */

/** The command the daemon runs. */
export function daemonCommand(bbxPath: string): string[] {
  return [bbxPath, "engine", "scheduler", "start"];
}

export function schedulerPlist(opts: { label: string; bbxPath: string; pathEnv: string; log: string }): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${opts.label}</string>
  <key>ProgramArguments</key>
  <array>
${daemonCommand(opts.bbxPath).map((arg) => `    <string>${arg}</string>`).join("\n")}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${opts.pathEnv}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${opts.log}</string>
  <key>StandardErrorPath</key>
  <string>${opts.log}</string>
</dict>
</plist>
`;
}

/** What is wrong with the installed plist's command, or null when `install` would write the same one. */
export function plistProblem(plist: string, bbxPath: string): string | null {
  const list = /<key>ProgramArguments<\/key>\s*<array>([\S\s]*?)<\/array>/.exec(plist)?.[1] ?? "";
  const installed = [...list.matchAll(/<string>([^<]*)<\/string>/g)].map((match) => match[1]).join(" ");
  const expected = daemonCommand(bbxPath).join(" ");
  if (installed === expected) return null;
  return `The installed plist runs \`${installed}\`, and this bbx would install \`${expected}\`. Run \`bbx engine scheduler install\`, then unload and load it.`;
}

/** What `launchctl list <label>` output says about a daemon that failed, or null. */
export function lastExitProblem(launchctlList: string): string | null {
  const status = /"LastExitStatus"\s*=\s*(-?\d+)/.exec(launchctlList)?.[1];
  return status === undefined || status === "0" ? null : `The daemon's last exit status was ${status}`;
}
