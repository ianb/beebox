/**
 * The weekly Mirrors scan: hand-kept lists that copy another list, a type's
 * members, or a folder's files, reported only when they are new since last week.
 *
 * The scan is PostHog's Coherence (`coherence query mirrors`), run read-only.
 * Most of what it surfaces is noise: in the 2026-12-05 trial about 10–15% of
 * the surfaced groups were worth acting on. So, as in `knip-sweep`, the run
 * keeps last week's group keys in `$SCHEDULE_STATE_DIR/last-groups.txt` and
 * hands off only groups that are new against it. The baseline is rewritten
 * after every real run that reports, so a group is news once; one the session
 * declines stays quiet. A group that leaves the surfaced set and comes back is
 * news again, and a group whose key is unchanged is not, even if its lists
 * drift further (see {@link groupKey}). The first run records the baseline and says so in an `fyi` alert.
 *
 * Coherence is not a workspace dependency. Its optional dependencies (pyright,
 * a TypeScript language server, TypeScript 5.9) would be hoisted into every
 * install. It runs with `npm exec` at a pinned version, with only the
 * TypeScript compiler it needs to parse. Telemetry, update checks, and install
 * scripts are off. It writes a `.coherence/` cache in the repository it scans,
 * so it scans a throwaway `--no-checkout` clone of this checkout's HEAD; the
 * reading comes from git objects, not the working tree. Nothing here runs
 * `coherence hooks install` or `ci install`.
 *
 * To move to a newer Coherence: bump {@link COHERENCE_VERSION} to a release at
 * least 7 days old (the repo's `minimumReleaseAge`), and delete the baseline
 * file so the next run records a new one instead of reporting every group whose
 * key the new version renders differently.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execa } from "execa";
import { ensureDevTempRoot } from "../../bin/lib/dev-tmp.js";
import { HANDOFF_BODY_MAX } from "../../bin/lib/schedules.js";

const COHERENCE_VERSION = "1.15.1";
/** The parser Coherence's mirror reading needs; its other optional dependencies are left out. */
const TYPESCRIPT_VERSION = "5.9.3";
/** A handoff lists at most this many groups, and says how many it left out. */
const MAX_LISTED = 40;
/** Pairs shown per group; one group can join dozens of lists. */
const MAX_PAIRS = 6;
/** Room left under the handoff limit for the header and the trailer. */
const BODY_BUDGET = HANDOFF_BODY_MAX - 4096;

const SCHEDULE_DIR = import.meta.dirname;
const REPO_ROOT = path.resolve(SCHEDULE_DIR, "..", "..");

function refuse(message: string): never {
  process.stderr.write(`mirrors-sweep: ${message}\n`);
  process.exit(2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

interface Side {
  file: string;
  line: number;
  name: string;
  form: string;
  members: number;
}

interface Finding {
  a: Side;
  b: Side;
  verdict: string;
  shared: number;
  onlyA: string[];
  onlyB: string[];
  /** Members that reached one side in a later commit than the other. */
  lagged: string[];
  /** A commit that added a member to one side only, as "<member> to <side> in <commit> (<subject>)". */
  missed: string[];
}

interface Group {
  rank: number;
  score: number;
  findings: Finding[];
}

function side(value: unknown): Side {
  if (!isRecord(value)) refuse("a finding side is not an object; has Coherence's JSON changed?");
  const { file, line, name, form, members } = value;
  if (typeof file !== "string" || typeof name !== "string") refuse("a finding side has no file or name");
  return {
    file,
    line: typeof line === "number" ? line : 0,
    name,
    form: typeof form === "string" ? form : "?",
    members: Array.isArray(members) ? members.length : 0,
  };
}

function missedCommit(entry: Record<string, unknown>): string {
  const text = (key: string): string => (typeof entry[key] === "string" ? entry[key] : "?");
  return `${text("member")} to ${text("side").toUpperCase()} in ${text("commit")} (${text("subject")})`;
}

function finding(value: unknown): Finding {
  if (!isRecord(value)) refuse("a finding is not an object");
  const history = isRecord(value["history"]) ? value["history"] : {};
  return {
    a: side(value["a"]),
    b: side(value["b"]),
    verdict: typeof value["verdict"] === "string" ? value["verdict"] : "?",
    shared: Array.isArray(value["shared"]) ? value["shared"].length : 0,
    onlyA: stringList(value["onlyA"]),
    onlyB: stringList(value["onlyB"]),
    lagged: stringList(history["lagged"]),
    missed: Array.isArray(history["missed"]) ? history["missed"].filter(isRecord).map(missedCommit) : [],
  };
}

/** The surfaced groups: the ones past Coherence's own cutoff (3 shared names, score 20). */
function surfacedGroups(report: unknown): Group[] {
  if (!isRecord(report)) refuse("the report is not a JSON object");
  const { groups, surfaced } = report;
  if (!Array.isArray(groups) || !Array.isArray(surfaced)) refuse("the report has no groups or surfaced list");
  const byRank = new Map<number, Group>();
  for (const raw of groups) {
    if (!isRecord(raw) || typeof raw["rank"] !== "number" || !Array.isArray(raw["findings"])) continue;
    byRank.set(raw["rank"], {
      rank: raw["rank"],
      score: typeof raw["score"] === "number" ? raw["score"] : 0,
      findings: raw["findings"].map(finding),
    });
  }
  return surfaced.map((rank) => {
    const group = typeof rank === "number" ? byRank.get(rank) : undefined;
    if (group === undefined) refuse(`surfaced rank ${String(rank)} names no group`);
    return group;
  });
}

/**
 * A group's identity across weeks: the lists it joins and the verdict on each
 * pair. Line numbers, scores and ranks move with unrelated edits and are left
 * out. A verdict is kept, so a copy that turns from `duplicate` to `drifted`
 * is news again.
 */
function groupKey(group: Group): string {
  const parts = group.findings.map((f) => [`${f.a.file}#${f.a.name}`, `${f.b.file}#${f.b.name}`].toSorted().join(" ~ ") + ` [${f.verdict}]`);
  return [...new Set(parts)].toSorted().join(" | ");
}

function brief(names: string[]): string {
  if (names.length === 0) return "none";
  const shown = names.slice(0, 8).map((n) => `\`${n}\``).join(", ");
  return names.length > 8 ? `${shown}, and ${String(names.length - 8)} more` : shown;
}

function location(s: Side): string {
  return s.line > 0 ? `${s.file}:${String(s.line)}` : s.file;
}

function describe(group: Group): string {
  const lines = [`### Group ${String(group.rank)} (score ${String(group.score)})`];
  for (const f of group.findings.slice(0, MAX_PAIRS)) {
    lines.push(
      `- **${f.verdict}**, ${String(f.shared)} shared`,
      `  - A: \`${location(f.a)}\` ${f.a.name} (${f.a.form}, ${String(f.a.members)})`,
      `  - B: \`${location(f.b)}\` ${f.b.name} (${f.b.form}, ${String(f.b.members)})`,
      `  - only in A: ${brief(f.onlyA)}; only in B: ${brief(f.onlyB)}`,
    );
    if (f.lagged.length > 0) lines.push(`  - reached one side later: ${brief(f.lagged)}`);
    for (const missed of f.missed.slice(0, 3)) lines.push(`  - added to one side only: ${missed}`);
    if (f.missed.length > 3) lines.push(`  - and ${String(f.missed.length - 3)} more one-sided additions`);
  }
  if (group.findings.length > MAX_PAIRS) lines.push(`- and ${String(group.findings.length - MAX_PAIRS)} more pairs in this group`);
  return lines.join("\n");
}

/** Coherence failed; thrown so the scan's `finally` removes the clone before the run exits. */
class ScanError extends Error {
  constructor(result: { exitCode?: number; stderr: string; stdout: string }) {
    super(
      result.exitCode === 0
        ? `coherence printed no JSON: ${result.stdout.slice(0, 500)}`
        : `coherence exited ${String(result.exitCode)}: ${result.stderr.slice(-2000)}`,
    );
    this.name = "ScanError";
  }
}

async function scan(): Promise<unknown> {
  const work = await fs.mkdtemp(path.join(ensureDevTempRoot(), "mirrors-sweep-"));
  try {
    const clone = path.join(work, "repo");
    await execa("git", ["clone", "--quiet", "--local", "--no-checkout", REPO_ROOT, clone]);
    const head = await execa("git", ["-C", clone, "rev-parse", "--short", "HEAD"]);
    console.log(`[mirrors-sweep] scanning ${head.stdout} with coherence ${COHERENCE_VERSION}`);
    const result = await execa(
      "npm",
      [
        "exec",
        "--yes",
        `--package=@posthog/coherence@${COHERENCE_VERSION}`,
        `--package=typescript@${TYPESCRIPT_VERSION}`,
        "--",
        "coherence",
        "query",
        "mirrors",
        "--json",
      ],
      {
        cwd: clone,
        reject: false,
        env: {
          COHERENCE_TELEMETRY: "0",
          DO_NOT_TRACK: "1",
          COHERENCE_NO_UPDATE_CHECK: "1",
          COHERENCE_NO_WARM_UP: "1",
          npm_config_omit: "optional",
          npm_config_ignore_scripts: "true",
          npm_config_update_notifier: "false",
          npm_config_fund: "false",
          npm_config_audit: "false",
        },
      },
    );
    if (result.exitCode !== 0) throw new ScanError(result);
    try {
      return JSON.parse(result.stdout);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      throw new ScanError(result);
    }
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

const stateDir = process.env["SCHEDULE_STATE_DIR"];
if (stateDir === undefined || stateDir === "") refuse("SCHEDULE_STATE_DIR is not set");
const baselineFile = path.join(stateDir, "last-groups.txt");
const dryRun = process.env["SCHEDULE_DRY_RUN"] === "1";
const schedulesCli = path.join(REPO_ROOT, "bin", "schedules");

const report = await scan().catch((e: unknown) => (e instanceof ScanError ? refuse(e.message) : Promise.reject(e)));
const groups = surfacedGroups(report);
const current = new Map(groups.map((g) => [groupKey(g), g]));
console.log(`[mirrors-sweep] ${String(groups.length)} surfaced groups`);

const previous = await fs.readFile(baselineFile, "utf8").then(
  (text) => new Set(text.split("\n").filter((line) => line !== "")),
  (e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? null : refuse(`cannot read ${baselineFile}: ${e.message}`)),
);

/** Records `keys` as the groups already reported. */
async function recordBaseline(keys: Iterable<string>): Promise<void> {
  // A dry run writes nothing, including the baseline, which would otherwise
  // make the next real run report nothing new.
  if (dryRun) {
    console.log(`[mirrors-sweep] dry run: would record ${String([...keys].length)} groups as the baseline.`);
    return;
  }
  await fs.writeFile(baselineFile, `${[...keys].toSorted().join("\n")}\n`, "utf8");
}

if (previous === null) {
  await recordBaseline(current.keys());
  await execa(
    schedulesCli,
    [
      "alert",
      "--priority",
      "fyi",
      "--title",
      `Mirrors baseline recorded, ${String(current.size)} groups`,
      "--message",
      "First run of this schedule: the groups Coherence surfaces today are the baseline, and later runs hand off only new ones. Nothing was changed.",
    ],
    { stdout: "inherit", stderr: "inherit" },
  );
  process.exit(0);
}

const added = [...current].filter(([key]) => !previous.has(key));
if (added.length === 0) {
  await recordBaseline(current.keys());
  process.exit(0);
}

// Groups in rank order, while they fit the count cap and the handoff's size
// limit. A group left out was not shown to the session, so it stays out of
// the baseline and is reported again next week.
const sections: string[] = [];
const unlisted = new Set<string>();
let size = 0;
for (const [key, group] of added) {
  const text = describe(group);
  if (sections.length >= MAX_LISTED || size + text.length + 1 > BODY_BUDGET) {
    unlisted.add(key);
    continue;
  }
  sections.push(text);
  size += text.length + 1;
}
// One group that alone passes the limit (MAX_PAIRS makes this unlikely) is
// cut to the budget, so the run never repeats a handoff that fails.
if (sections.length === 0) {
  const [firstKey, firstGroup] = added[0] ?? refuse("no new group to list");
  unlisted.delete(firstKey);
  sections.push(describe(firstGroup).slice(0, BODY_BUDGET));
}
const listedCount = sections.length;
const body = [
  `Coherence's Mirrors scan surfaced ${String(added.length)} group${added.length === 1 ? "" : "s"} that were not in last week's report. Each group pairs lists whose names overlap; A and B are the two lists. A folder side lists its files.`,
  "",
  ...sections,
  "",
  ...(added.length > listedCount ? [`${String(added.length - listedCount)} more new groups are not listed and will be reported next week. This many usually means a scanner change, not new code.`, ""] : []),
].join("\n");

if (dryRun) console.log("[mirrors-sweep] dry run: the handoff below is printed, not recorded.");
await execa(
  schedulesCli,
  ["handoff", "--title", `${String(added.length)} new Mirrors group${added.length === 1 ? "" : "s"}`, "--body", "-"],
  { input: body, stdout: "inherit", stderr: "inherit" },
);
// Only after the handoff is recorded: a failed handoff leaves these groups new.
await recordBaseline([...current.keys()].filter((key) => !unlisted.has(key)));
