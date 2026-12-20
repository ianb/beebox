// # Workstream list registry projection
//
// In-flight and failed launch records are visible before a worktree exists.
// Removed workstreams remain opt-in ghost rows, and every registry-only shape
// makes absence explicit.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const repoRoot = resolve(process.cwd(), "..");
const workstreams = join(repoRoot, "bin/workstreams");

async function list(stateDir: string, options: { worktreeRoot: string; includeRemoved: boolean }) {
  const args = ["list", "--json"];
  if (options.includeRemoved) args.push("--include-removed");
  const result = await execFileAsync(workstreams, args, {
    env: {
      ...process.env,
      BBX_BOX_ROOT: join(stateDir, "boxes"),
      BBX_STATE_DIR: stateDir,
      BBX_WORKTREE_ROOT: options.worktreeRoot,
    },
  });
  return JSON.parse(result.stdout);
}

async function listResult(stateDir: string, worktreeRoot: string) {
  return execFileAsync(workstreams, ["list", "--json"], {
    env: { ...process.env, BBX_BOX_ROOT: join(stateDir, "boxes"), BBX_STATE_DIR: stateDir, BBX_WORKTREE_ROOT: worktreeRoot },
  });
}

// ## Removed records appear only when requested
void test("Removed records appear only when requested", async (t) => {
  t.teardown(async () => {
    try {
      await rm(root, { recursive: true, force: true });
    } catch (error) {
      t.error(error);
    }
  });
  const root = await mkdtemp(join(tmpdir(), "workstream-list-test-"));
  const stateDir = join(root, "state");
  const worktreeRoot = join(root, "worktrees");
  await mkdir(join(stateDir, "workstreams"), { recursive: true });
  await mkdir(worktreeRoot, { recursive: true });
  await writeFile(join(stateDir, "workstreams/culled.json"), JSON.stringify({
    name: "culled",
    branch: "worktree-culled",
    agent: "claude",
    sessionId: "session-id",
    updatedAt: "2026-08-09T00:00:00Z",
    removed: { at: "2026-08-09T00:00:00Z", finalSha: "abc", merged: true },
  }));
  const pendingStartedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  // The launch lease lasts one hour.
  const pendingExpiresAt = new Date(Date.parse(pendingStartedAt) + 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  await writeFile(join(stateDir, "workstreams/pending-launch.json"), JSON.stringify({
    name: "pending-launch",
    branch: "worktree-pending-launch",
    launch: { token: "pending-token", startedAt: pendingStartedAt },
  }));
  await writeFile(join(stateDir, "workstreams/expired-launch.json"), JSON.stringify({
    name: "expired-launch",
    branch: "worktree-expired-launch",
    launch: { token: "expired-token", startedAt: "2026-01-01T00:00:00Z" },
  }));
  const ordinary = await list(stateDir, { worktreeRoot, includeRemoved: false });
  const launchRows = [
    {
      name: "expired-launch",
      branch: "worktree-expired-launch",
      path: null,
      box: null,
      url: null,
      git: null,
      runtime: { state: "absent" },
      agent: { state: "none", reason: "launch=expired" },
      session: {
        agent: null,
        hasSession: false,
        tty: null,
        baseSha: null,
        removed: null,
        archived: null,
        description: null,
        launch: {
          state: "expired",
          startedAt: "2026-01-01T00:00:00Z",
          expiresAt: "2026-01-01T01:00:00Z",
          failedAt: null,
          reason: "launch-lease-expired",
        },
      },
      routing: { state: "uncertain", action: "investigate", lastActivityAt: null },
      boxState: { testSetup: false, keepUnmerged: false, pristine: null },
      schedule: null,
    },
    {
      name: "pending-launch",
      branch: "worktree-pending-launch",
      path: null,
      box: null,
      url: null,
      git: null,
      runtime: { state: "absent" },
      agent: { state: "launching", reason: "signal=launch-lease" },
      session: {
        agent: null,
        hasSession: false,
        tty: null,
        baseSha: null,
        removed: null,
        archived: null,
        description: null,
        launch: {
          state: "active",
          startedAt: pendingStartedAt,
          expiresAt: pendingExpiresAt,
          failedAt: null,
          reason: null,
        },
      },
      routing: { state: "launching", action: "wait-for-launch", lastActivityAt: null },
      boxState: { testSetup: false, keepUnmerged: false, pristine: null },
      schedule: null,
    },
  ];
  t.check(ordinary, launchRows);

  const rows = await list(stateDir, { worktreeRoot, includeRemoved: true });
  t.check(rows.find((row: { name: string }) => row.name === "culled"), {
    name: "culled",
    branch: "worktree-culled",
    path: null,
    box: null,
    url: null,
    git: null,
    runtime: {
      state: "absent",
    },
    agent: {
      state: "none",
      reason: "no-worktree",
    },
    session: {
      agent: "claude",
      hasSession: true,
      tty: null,
      baseSha: null,
      removed: {
        at: "2026-08-09T00:00:00Z",
        finalSha: "abc",
        merged: true,
      },
      archived: null,
      description: null,
      launch: {
        state: "none",
        startedAt: null,
        expiresAt: null,
        failedAt: null,
        reason: null,
      },
    },
    routing: {
      state: "removed",
      action: "resume-with-briefing",
      lastActivityAt: "2026-08-09T00:00:00Z",
    },
    boxState: {
      testSetup: false,
      keepUnmerged: false,
      pristine: null,
    },
    schedule: null,
  });

  // ## Stray directories are visible anomalies, not rows

  await mkdir(join(worktreeRoot, "scratch"));
  const stray = await listResult(stateDir, worktreeRoot);
  t.check({ rows: JSON.parse(stray.stdout), stderr: stray.stderr }, {
    rows: launchRows,
    stderr: `workstreams list: ignoring non-worktree directory: ${join(worktreeRoot, "scratch")}\n`,
  });
});

// ## The one-pass projection agrees with the per-record functions
//
// `list` answers plain registry records in one jq pass
// (`workstream_registry_fast_rows`) and sends the rest through the per-record
// functions. `WORKSTREAMS_LIST_SLOW=1` sends every record through the
// per-record functions; both must print the same rows.
void test("The one-pass projection agrees with the per-record functions", async (t) => {
  t.teardown(async () => {
    try {
      await rm(root, { recursive: true, force: true });
    } catch (error) {
      t.error(error);
    }
  });
  const root = await mkdtemp(join(tmpdir(), "workstream-list-test-"));
  const stateDir = join(root, "state");
  const worktreeRoot = join(root, "worktrees");
  await mkdir(join(stateDir, "workstreams"), { recursive: true });
  await mkdir(worktreeRoot, { recursive: true });
  const recent = new Date(Date.now() - 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const records: Record<string, string> = {
    "removed-plain": JSON.stringify({ agent: "codex", description: "d", removed: { at: "2026-08-09T00:00:00Z", merged: true } }),
    "removed-pretty": JSON.stringify({ launch: null, removed: { at: "2026-08-10T00:00:00Z" }, launchedAt: "2026-08-11T00:00:00Z" }, null, 2),
    "removed-archived": JSON.stringify({ removed: { at: "2026-08-09T00:00:00Z" }, archived: { at: "2026-08-10T00:00:00Z" } }),
    "removed-no-stamp-old": JSON.stringify({ removed: { merged: true }, launchedAt: "2026-01-01T00:00:00Z" }),
    "removed-no-stamp-recent": JSON.stringify({ removed: { merged: true }, launchedAt: recent }),
    "removed-no-stamp-at-all": JSON.stringify({ removed: { merged: true } }),
    "removed-bad-stamp": JSON.stringify({ removed: { at: "yesterday" } }),
    "removed-as-string": JSON.stringify({ removed: "2026-08-09T00:00:00Z" }),
    "scheduled-resting": JSON.stringify({ kind: "scheduled", description: "a schedule" }),
    "never-removed": JSON.stringify({ agent: "claude", sessionId: "s" }),
    "failed-launch": JSON.stringify({ launch: { token: "x", startedAt: "2026-01-01T00:00:00Z", failedAt: "2026-01-01T00:01:00Z" } }),
    "not-json": "{ nope",
    "not-an-object": "[1, 2]",
    "empty-file": "",
  };
  for (const [name, text] of Object.entries(records)) {
    await writeFile(join(stateDir, `workstreams/${name}.json`), text);
  }
  const run = async (includeRemoved: boolean, slow: boolean) => {
    const args = ["list", "--json"];
    if (includeRemoved) args.push("--include-removed");
    const result = await execFileAsync(workstreams, args, {
      env: {
        ...process.env,
        BBX_BOX_ROOT: join(stateDir, "boxes"),
        BBX_STATE_DIR: stateDir,
        BBX_WORKTREE_ROOT: worktreeRoot,
        WORKSTREAMS_LIST_SLOW: slow ? "1" : "0",
      },
    });
    return { rows: JSON.parse(result.stdout), stderr: result.stderr };
  };
  const slowAll = await run(true, true);
  const fastAll = await run(true, false);
  t.check(fastAll, slowAll);
  t.check(
    slowAll.rows.map((row: { name: string; routing: { state: string } }) => `${row.name}: ${row.routing.state}`),
    [
      "failed-launch: uncertain",
      "removed-archived: uncertain",
      "removed-as-string: uncertain",
      "removed-bad-stamp: removed",
      "removed-no-stamp-at-all: uncertain",
      "removed-no-stamp-old: stale",
      "removed-no-stamp-recent: uncertain",
      "removed-plain: removed",
      "removed-pretty: removed",
      "scheduled-resting: scheduled",
    ],
  );
  const slowOrdinary = await run(false, true);
  const fastOrdinary = await run(false, false);
  t.check(fastOrdinary, slowOrdinary);
});
