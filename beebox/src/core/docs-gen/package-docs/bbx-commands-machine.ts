/**
 * Machine-level command sections of the `bbx` command reference doc
 * (bbx-commands.md): `bbx secrets` and `bbx host install`. Moved from the
 * agent guide's SECRETS and TOOLS sections, which keep the rules and point
 * here. Assembled by generateBbxCommands().
 */

/** The `bbx secrets` and `bbx host install` sections. */
export function bbxCommandsMachine(): string[] {
  return [
    "## bbx secrets",
    "",
    "The agent-facing `bbx secrets` verbs. Where credentials live, and why never in the box, is in the agent guide's SECRETS section.",
    "",
    "```",
    "bbx secrets declare <name> --access agent|server --note \"<what it is, where to get it, what you need it for>\"",
    "bbx secrets status <box>",
    "```",
    "",
    "`bbx secrets status <this box>` shows what this box has and what it is still waiting on (your own box only — the machine's other boxes are the boxholder's business).",
    "",
    "- **`--access` says who needs to read the key.** `agent` when code you write reads it — a trick's `secrets.json`, a script that resolves it at call time; `server` when only a built-in Bee Box feature does. It is a request: the boxholder decides what to grant, and asking for `agent` grants nothing.",
    "- **Building something new on a key that is already granted?** A trick's `secrets.json` `reason` is recorded with each read, and the boxholder sees it on the key. If the key is granted at `server` and your new code reads it, tell the boxholder it needs `agent` access; re-running `declare --access agent` shows them the request.",
    "",
    "## bbx host install",
    "",
    "```",
    "bbx host install <pkg...> --why \"<reason>\"",
    "```",
    "",
    "Missing a command-line tool that Debian/Ubuntu packages (e.g. `glabels`)? `bbx host install <pkg> --why \"<reason>\"` records it in `_config/host-packages.json` and installs it from the distro repositories; commit the file. The host refuses packages that add a service or upgrade anything, and a host without support (macOS) only records the need. After either, ask the boxholder; don't suggest `sudo apt`. Python libraries are not host packages.",
    "",
  ];
}
