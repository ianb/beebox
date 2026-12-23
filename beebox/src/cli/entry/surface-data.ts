/**
 * Who each `bbx` verb is for — the whole classification, as data.
 *
 * The rule (boxholder, 2026-09-14 and 2026-12-23): `bbx` carries what a box
 * agent has a reason to run, whether from chat or a scheduled script. A verb
 * only our own code runs, or only a person — the hub or the reactor spawns it,
 * a stock procedure's checks call it, systemd starts it, deploy runs it, or a
 * developer types it — does not belong in `bbx`. Until those verbs can leave
 * the binary
 * (`issues/code-quality/2026-08-08-extract-bbx-serve-from-the-box-cli.md`),
 * they live under `bbx engine`, and this table is the list that extraction
 * takes.
 *
 * Rare use is still a reason: an agent runs `tick` to start a schedule now, and
 * `validate` sends it to `migrate-fields`. Both stay.
 *
 * No `Command` objects here. `surface-build.ts` is the only module that maps a
 * name to a registration, so a test can import this table without loading the
 * CLI (`test/cli/entry.surface.test.ts`).
 */

/** Who a verb is for: the box agent, or our own code, a person or a unit file. */
export type Audience = "agent" | "engine";

/**
 * How the agent-surface test exercises a verb. Exactly one arm, so an entry
 * cannot silently have neither — a verb with no safe invocation has to say why
 * rather than just omit the field.
 */
export type Smoke =
  /** Argv (after `bbx`) that is safe, read-only, and needs no fixtures. */
  | { readonly run: readonly string[] }
  /** Why this verb has no such invocation. */
  | { readonly skip: string };

interface Verb {
  readonly name: string;
  /**
   * The subcommands this entry owns. Present only for a family that splits
   * across audiences, where two entries share a `name`.
   */
  readonly subcommands?: readonly string[];
}

export type SurfaceEntry =
  | (Verb & { readonly audience: "agent"; readonly smoke: Smoke })
  /** `reason` is required: an eviction has to justify itself in the table. */
  | (Verb & { readonly audience: "engine"; readonly reason: string });

/** Mutating verbs share a skip reason; naming it once keeps them comparable. */
const MUTATES = { skip: "mutates box content; no read-only form" } as const;

export const SURFACE: readonly SurfaceEntry[] = [
  // ---- Cards and box content -------------------------------------------
  { name: "create", audience: "agent", smoke: MUTATES },
  { name: "rm", audience: "agent", smoke: MUTATES },
  { name: "mv", audience: "agent", smoke: MUTATES },
  { name: "ls", audience: "agent", smoke: { run: ["ls", "."] } },
  { name: "search", audience: "agent", smoke: { run: ["search", "zqxjkv"] } },
  { name: "refs", audience: "agent", smoke: { skip: "needs an existing card to list the references to" } },
  { name: "contains", audience: "agent", smoke: { run: ["contains", "list"] } },
  { name: "todos", audience: "agent", smoke: { run: ["todos"] } },
  { name: "query", audience: "agent", smoke: { run: ["query", "todos"] } },
  { name: "validate", audience: "agent", smoke: { run: ["validate"] } },
  { name: "refresh-maps", audience: "agent", smoke: MUTATES },
  { name: "extfile", audience: "agent", smoke: MUTATES },
  { name: "attachments", audience: "agent", smoke: { run: ["attachments", "verify"] } },
  { name: "pdf", audience: "agent", smoke: { skip: "needs an existing pdf card to re-extract" } },
  { name: "relink", audience: "agent", smoke: MUTATES },
  { name: "migrate-fields", audience: "agent", smoke: MUTATES },

  // ---- Questions and jobs ----------------------------------------------
  { name: "answer", audience: "agent", smoke: MUTATES },
  { name: "question", audience: "agent", smoke: MUTATES },
  { name: "finish", audience: "agent", smoke: { skip: "deletes the job card it is given" } },
  { name: "intake", audience: "agent", smoke: MUTATES },
  { name: "triage", audience: "agent", smoke: { run: ["triage", "decisions", "--json"] } },
  { name: "handle", audience: "agent", smoke: MUTATES },
  { name: "procedure", audience: "agent", smoke: { run: ["procedure", "list"] } },
  { name: "trick", audience: "agent", smoke: { run: ["trick"] } },
  // Installed plugins, active or not, and the stubs an active one still lacks.
  { name: "plugins", audience: "agent", smoke: { run: ["plugins", "list"] } },
  { name: "host", audience: "agent", smoke: { skip: "installs system packages as root through sudo" } },

  // ---- Reading the box's own state -------------------------------------
  { name: "status", audience: "agent", smoke: { run: ["status"] } },
  { name: "template", audience: "agent", smoke: { skip: "diff needs a parked file; accept and resolve mutate the box" } },
  { name: "health", audience: "agent", smoke: { run: ["health"] } },
  { name: "scheduled", audience: "agent", smoke: { run: ["scheduled"] } },
  // Per-box, not fleet-wide: `--box` defaults to the current directory, and the
  // generated reference tells agents to reach for `tick --script <name> --force`
  // when the boxholder asks for a run from chat. The scheduler daemon does not
  // go through this verb — it calls `runTick` in-process.
  { name: "tick", audience: "agent", smoke: { run: ["tick", "--dry-run"] } },
  // Read-only: the paths changed since a commit, for a schedule's `runs:`.
  { name: "changes", audience: "agent", smoke: { run: ["changes", "--since", "HEAD"] } },
  // Writes a scheduled run's summary to `$BBX_SUMMARY_FILE`; outside a run it only prints.
  { name: "run-summary", audience: "agent", smoke: { run: ["run-summary", "smoke"] } },
  // Runs and reads web data sources (`_config/sources/`); a schedule's `runs:` calls `source run` and `source watch`.
  { name: "source", audience: "agent", smoke: { run: ["source", "--help"] } },
  // Asks Jev about stdin through an authored judgment card; `judge --dry-run`
  // sends nothing but still needs a card to read, which a smoke box lacks.
  { name: "judge", audience: "agent", smoke: { skip: "needs a judgment card fixture; test/cli/commands/judge/command.test.ts runs --dry-run" } },
  { name: "session", audience: "agent", smoke: { run: ["session", "--list"] } },
  { name: "docs", audience: "agent", smoke: { skip: "`refresh` rewrites generated docs and commits" } },
  { name: "agent-context", audience: "agent", smoke: { run: ["agent-context"] } },
  { name: "location", audience: "agent", smoke: { run: ["location", "get"] } },
  { name: "view", audience: "agent", smoke: { run: ["view", "check"] } },
  { name: "figure", audience: "agent", smoke: { run: ["figure", "run"] } },
  { name: "doctor", audience: "agent", smoke: { skip: "repairs box configuration by default" } },

  // ---- Talking to the boxholder ----------------------------------------
  { name: "chat", audience: "agent", smoke: { run: ["chat", "whats-changed"] } },
  { name: "notify", audience: "agent", smoke: { skip: "sends a notification; `--check` exits 1 on a box with no channel" } },
  // Sets a check-in or writes a reminder card; `--help` is the read-only form.
  { name: "remind", audience: "agent", smoke: { run: ["remind", "--help"] } },

  // ---- Credentialed: these delegate to the box's server under the agent
  //      profile (`cli/lib/credentialed-verb.ts`), which is exactly what the
  //      smoke run is checking.
  { name: "calendar", audience: "agent", smoke: { run: ["calendar", "today"] } },
  { name: "drive", audience: "agent", smoke: { run: ["drive", "status"] } },
  { name: "connector", audience: "agent", smoke: { run: ["connector", "gmail", "pending"] } },
  { name: "force-wakeup", audience: "agent", smoke: { skip: "runs a real wakeup cycle on the server" } },
  // Runs agent-browser inside the engine's browser host (`POST /api/browser/exec`).
  { name: "browser", audience: "agent", smoke: { skip: "starts a real browser" } },
  { name: "webpage", audience: "agent", smoke: { skip: "fetches a real page" } },

  // ---- Ingestion --------------------------------------------------------
  { name: "scan-import", audience: "agent", smoke: { skip: "needs input files to import" } },
  { name: "upload", audience: "agent", smoke: { skip: "needs input files to upload" } },

  // ---- Split families ---------------------------------------------------
  {
    name: "scheduler",
    subcommands: ["status", "log"],
    audience: "agent",
    smoke: { skip: "inspects a launchd/systemd daemon the test host may not run" },
  },
  {
    name: "scheduler",
    subcommands: ["start", "pass", "install", "uninstall"],
    audience: "engine",
    reason: "daemon lifecycle: `start` is a systemd and launchd ExecStart, `install` writes the launchd plist",
  },
  {
    name: "pub",
    subcommands: ["status", "prepare", "id", "files", "cat"],
    audience: "agent",
    smoke: { run: ["pub", "id"] },
  },
  {
    name: "secrets",
    subcommands: ["declare", "status"],
    audience: "agent",
    smoke: { skip: "`status` takes a box slug this test does not know" },
  },
  {
    name: "secrets",
    subcommands: ["set", "rm", "grant", "revoke", "list", "copy-grants", "export-box", "migrate"],
    audience: "engine",
    reason: "mutations refuse an agent session without --agent-confirmed; `list` and `copy-grants` span the machine",
  },

  // ---- Engine: run by our own code, a person or a unit file --------------
  { name: "backup", audience: "engine", reason: "operator-configured encrypted snapshots and restore of machine-owned box state" },
  { name: "maintenance", audience: "engine", reason: "deploy holds box ownership across activation; runs as root and spans the fleet" },
  { name: "serve", audience: "engine", reason: "the hub spawns one per box (src/hub/supervisor/core.ts:441)" },
  { name: "browser-host", audience: "engine", reason: "the engine spawns one per box (src/core/browser/host/start.ts)" },
  { name: "hub", audience: "engine", reason: "a systemd ExecStart, and the dev router's backend spawn" },
  { name: "boxes", audience: "engine", reason: "the machine-wide box manifest; an agent has no second box" },
  { name: "activity", audience: "engine", reason: "reports across every box; the deploy's at-rest gate" },
  { name: "wakeup", audience: "engine", reason: "tooling profile only; `force-wakeup` is the agent's counterpart" },
  { name: "tailscale", audience: "engine", reason: "machine networking, outside any box" },
  { name: "auth", audience: "engine", reason: "local accounts; every verb refuses an agent session without --agent-confirmed" },
  { name: "init", audience: "engine", reason: "scaffolds the box installation rather than its content" },
  { name: "upgrade", audience: "engine", reason: "bumps the box's engine dependency; an installation act" },
  { name: "migrate", audience: "engine", reason: "applies data migrations to the installation; deploy sweeps every box" },
  {
    name: "todo-review",
    audience: "engine",
    reason: "the stock todo-review procedure's precheck and validate; `verify` retires todos and commits, and the agent's side is the brief `check` prints",
  },
  {
    name: "question-review",
    audience: "engine",
    reason: "the stock question-review procedure's precheck and validate; `verify` writes the review latch, and the agent's side is the brief `check` prints",
  },
  {
    name: "source-review",
    audience: "engine",
    reason: "the stock source-review procedure's precheck, record and validate; the agent's side is the brief `check` prints, which names `record`",
  },
  {
    name: "intentions",
    audience: "engine",
    reason: "the stock refresh-intentions procedure's precheck and validate; `verify` writes the review record, and the agent's side is the brief `check` prints",
  },
  {
    name: "retro",
    audience: "engine",
    reason: "the stock process-retrospective procedure's precheck and scan; the agent's side is the reports it writes",
  },
  { name: "reactor", audience: "engine", reason: "wakeup processes jobs in-process; the verb serves the field test and user-story journeys" },
  { name: "finalize", audience: "engine", reason: "the reactor spawns it after its last cycle (src/core/reactor/engine/subprocess.ts)" },
  { name: "usage", audience: "engine", reason: "a token report for a person; no agent task reads it" },
  { name: "pairing", audience: "engine", reason: "registers a stand-in phone for a developer testing push (docs/notifications.md)" },
  { name: "field-test", audience: "engine", reason: "the agent field-test harness, run by a developer in this repo" },
];
