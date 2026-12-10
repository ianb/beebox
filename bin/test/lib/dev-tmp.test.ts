// # The dev temp root
//
// Every development entry point replaces an OS-default TMPDIR with one private,
// swept root (plan:dev-tmpdir). The rule exists twice, in `bin/lib/dev-tmp.ts`
// and `bin/lib/dev-tmp.sh` (shell entry points start no Node); each case below
// runs against both, so the copies cannot drift.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { spawnSync } from "node:child_process";
import { chmodSync, lutimesSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { devTempEnv, devTempRoot, ensureDevTempRoot, sweepDevTempRoot } from "../../lib/dev-tmp.ts";
import { scheduleEnv } from "../../lib/schedules-exec.ts";

const SH = resolve(import.meta.dirname, "../../lib/dev-tmp.sh");

/** The shell copy's result: the exported variables, or its error line. */
function shell(root: string, { tmpdir: tmpdirValue, extra }: { tmpdir?: string | undefined; extra?: Record<string, string> }): Record<string, string> {
  const env: Record<string, string> = { PATH: process.env["PATH"] ?? "", LANG: "en_US.UTF-8", ...extra };
  if (tmpdirValue !== undefined) env["TMPDIR"] = tmpdirValue;
  const script = `. ${JSON.stringify(SH)}; dev_tmp_export ${JSON.stringify(root)} || exit 1; printf '%s\\n' "TMPDIR=$TMPDIR" "TMP=$TMP" "TEMP=$TEMP" "BBX_OS_TMPDIR=\${BBX_OS_TMPDIR:-}"`;
  const result = spawnSync("bash", ["-c", script], { env, encoding: "utf8" });
  if (result.status !== 0) return { error: result.stderr.trim() };
  return Object.fromEntries(result.stdout.trim().split("\n").map((line) => {
    const at = line.indexOf("=");
    return [line.slice(0, at), line.slice(at + 1)];
  }));
}

/** The TS copy's result in the same shape: what the process would end up with. */
function typescript(root: string, { tmpdir: tmpdirValue, extra }: { tmpdir?: string | undefined; extra?: Record<string, string> }): Record<string, string> {
  try {
    ensureDevTempRoot(root);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const moved = devTempEnv({ TMPDIR: tmpdirValue, ...extra }, root);
  const kept = tmpdirValue ?? "";
  return {
    TMPDIR: moved["TMPDIR"] ?? kept,
    TMP: moved["TMP"] ?? "",
    TEMP: moved["TEMP"] ?? "",
    BBX_OS_TMPDIR: moved["BBX_OS_TMPDIR"] ?? "",
  };
}

/**
 * A home short enough that `<home>/.cache/beebox/tmp` fits the 51-byte cap:
 * under `os.tmpdir()` (`/var/folders/...`, or the dev root itself) it would not.
 */
function scratchHome(t: Test): string {
  // Resolved: macOS's /tmp is itself a symlink, and the root must not pass through one.
  const home = mkdtempSync(join(realpathSync("/tmp"), "dt-"));
  t.teardown(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

// ## An OS-default TMPDIR moves to the root; a deliberate one stays
//
// Unset and macOS's `/var/folders/...` are the OS's choice. Anything else was
// chosen by a caller (publication's private build dir) and is kept; the shell
// copy then exports nothing, so TMP/TEMP stay as they were.
void test("An OS-default TMPDIR moves to the root; a deliberate one stays", async (t) => {
  const root = devTempRoot(scratchHome(t));
  const moved = (from: string) => ({ TMPDIR: root, TMP: root, TEMP: root, BBX_OS_TMPDIR: from });
  const cases: { name: string; tmpdir: string | undefined; expected: Record<string, string> }[] = [
    { name: "unset", tmpdir: undefined, expected: moved("/tmp") },
    { name: "macOS default", tmpdir: "/var/folders/r2/abc/T/", expected: moved("/var/folders/r2/abc/T/") },
    { name: "macOS default via /private", tmpdir: "/private/var/folders/r2/abc/T", expected: moved("/private/var/folders/r2/abc/T") },
  ];
  t.check(
    Object.fromEntries(cases.map((c) => [c.name, { ts: typescript(root, { tmpdir: c.tmpdir }), sh: shell(root, { tmpdir: c.tmpdir }) }])),
    Object.fromEntries(cases.map((c) => [c.name, { ts: c.expected, sh: c.expected }])),
  );
  // A subdirectory of the macOS default is somebody's choice (a test's own temp dir).
  const deliberates = ["/x/bbx-publish-prepare-abc123/tmp", "/var/folders/r2/abc/T/bbx-test-tmp"];
  t.check(
    Object.fromEntries(deliberates.map((d) => [d, { ts: typescript(root, { tmpdir: d }), sh: shell(root, { tmpdir: d })["TMPDIR"] }])),
    Object.fromEntries(deliberates.map((d) => [d, { ts: { TMPDIR: d, TMP: "", TEMP: "", BBX_OS_TMPDIR: "" }, sh: d }])),
  );
  t.check(statSync(root).mode & 0o777, 0o700);
  // Node falls back to TMP when TMPDIR is unset, so a set TMP is a choice too.
  t.check(
    { ts: typescript(root, { extra: { TMP: "/chosen" } })["TMPDIR"], sh: shell(root, { extra: { TMP: "/chosen" } })["TMPDIR"] },
    { ts: "", sh: "" },
  );
});

// ## A root that is not a private directory of this user's is refused
//
// The daily sweep trashes old entries under the root, so it must be the
// directory this code made, not one a symlink or a loose mode points it at.
void test("A root that is not a private directory of this user's is refused", async (t) => {
  const linkedHome = scratchHome(t);
  const linked = devTempRoot(linkedHome);
  mkdirSync(join(linkedHome, ".cache", "beebox"), { recursive: true });
  symlinkSync(linkedHome, linked);
  const loose = devTempRoot(scratchHome(t));
  mkdirSync(loose, { recursive: true });
  chmodSync(loose, 0o755);
  const tooLong = devTempRoot(join(scratchHome(t), "x".repeat(60)));
  // 47 characters, 63 bytes: the socket limit is in bytes.
  const multibyte = devTempRoot(join(scratchHome(t).slice(0, 12), "é".repeat(16)));
  const parentLinkHome = scratchHome(t);
  const elsewhere = scratchHome(t);
  mkdirSync(join(elsewhere, "tmp"), { mode: 0o700 });
  mkdirSync(join(parentLinkHome, ".cache"));
  symlinkSync(elsewhere, join(parentLinkHome, ".cache", "beebox"));
  const parentLinked = devTempRoot(parentLinkHome);
  const errorOf = (r: Record<string, string>) => (r["error"] ?? "(none)").replace(/^dev temp root \S+: /u, "");
  t.check(
    {
      symlink: [errorOf(typescript(linked, {})), errorOf(shell(linked, {}))],
      loose: [errorOf(typescript(loose, {})), errorOf(shell(loose, {}))],
      tooLong: [errorOf(typescript(tooLong, {})), errorOf(shell(tooLong, {}))],
      multibyte: [errorOf(typescript(multibyte, {})), errorOf(shell(multibyte, {}))],
      parentLinked: [errorOf(typescript(parentLinked, {})), errorOf(shell(parentLinked, {}))],
    },
    {
      symlink: ["is a symlink", "is a symlink"],
      loose: ["has mode 755, not 700", "has mode 755, not 700"],
      tooLong: [
        "longer than 51 bytes, so sockets under it would pass the 103-byte limit",
        "longer than 51 bytes, so sockets under it would pass the 103-byte limit",
      ],
      multibyte: [
        "longer than 51 bytes, so sockets under it would pass the 103-byte limit",
        "longer than 51 bytes, so sockets under it would pass the 103-byte limit",
      ],
      parentLinked: [`resolves to ${join(elsewhere, "tmp")} through a symlink`, `resolves to ${join(elsewhere, "tmp")} through a symlink`],
    },
  );
});

// ## The root is the account's, whatever HOME says
//
// Tests run with a throwaway HOME; the root still resolves from the password
// database, so a launcher under test finds the same short root as a real session.
void test("The root is the account's, whatever HOME says", async (t) => {
  const result = spawnSync("bash", ["-c", `. ${JSON.stringify(SH)}; dev_tmp_export && printf %s "$TMPDIR"`], {
    env: { PATH: process.env["PATH"] ?? "", HOME: "/nonexistent-home" },
    encoding: "utf8",
  });
  t.check({ status: result.status, root: result.stdout }, { status: 0, root: devTempRoot() });
});

// ## Scheduled runs use the root
//
// launchd starts the schedule tick with only PATH, so its TMPDIR is the OS
// default; `scheduleEnv` is the env of both a schedule's own script and a
// scheduled agent, so both land in the root.
void test("Scheduled runs use the root", async (t) => {
  const prior = process.env["TMPDIR"];
  t.teardown(() => {
    if (prior === undefined) delete process.env["TMPDIR"];
    else process.env["TMPDIR"] = prior;
  });
  const input = { name: "n", dir: "/d", runId: "r", stateDir: "/s", dryRun: false };
  process.env["TMPDIR"] = "/var/folders/r2/abc/T/";
  const moved = scheduleEnv(input);
  process.env["TMPDIR"] = "/x/chosen";
  const kept = scheduleEnv(input);
  t.check(
    { moved: [moved["TMPDIR"], moved["BBX_OS_TMPDIR"]], kept: kept["TMPDIR"] },
    { moved: [devTempRoot(), "/var/folders/r2/abc/T/"], kept: "/x/chosen" },
  );
});

// ## The daily sweep removes only entries idle for a week
//
// Each top-level entry is aged by its newest mtime, its own included, walked
// with lstat: a symlink is a leaf (a view build links into node_modules, which
// changes on every install), and a folder made today of old files is fresh.
void test("The daily sweep removes only entries idle for a week", async (t) => {
  const root = devTempRoot(scratchHome(t));
  ensureDevTempRoot(root);
  const now = Date.now();
  const old = (now - 10 * 24 * 60 * 60 * 1000) / 1000;
  const age = (p: string) => utimesSync(p, old, old);
  const fresh = mkdtempSync(join(realpathSync("/tmp"), "dt-fresh-"));
  t.teardown(() => rmSync(fresh, { recursive: true, force: true }));

  writeFileSync(join(root, "stale-file"), "x");
  age(join(root, "stale-file"));
  writeFileSync(join(root, "fresh-file"), "x");
  mkdirSync(join(root, "made-today"));
  writeFileSync(join(root, "made-today", "old-content"), "x");
  age(join(root, "made-today", "old-content"));
  mkdirSync(join(root, "calib-abc123"));
  writeFileSync(join(root, "calib-abc123", "frame-0001.png"), "x");
  age(join(root, "calib-abc123", "frame-0001.png"));
  age(join(root, "calib-abc123"));
  mkdirSync(join(root, "bbx-view-abc"));
  symlinkSync(fresh, join(root, "bbx-view-abc", "node_modules"));
  lutimesSync(join(root, "bbx-view-abc", "node_modules"), old, old);
  age(join(root, "bbx-view-abc"));
  writeFileSync(join(root, "bbx-chat-session-0123abcd.id"), "id");
  age(join(root, "bbx-chat-session-0123abcd.id"));
  // Unreadable: kept, and the rest of the sweep still runs.
  mkdirSync(join(root, "locked"));
  age(join(root, "locked"));
  chmodSync(join(root, "locked"), 0o000);
  t.teardown(() => chmodSync(join(root, "locked"), 0o700));

  const wouldGo = sweepDevTempRoot({ now, dryRun: true, root });
  const removed = sweepDevTempRoot({ now, dryRun: false, root });
  t.check(
    { wouldGo, removed, left: readdirSync(root).toSorted() },
    {
      wouldGo: ["bbx-view-abc", "calib-abc123", "stale-file"],
      removed: ["bbx-view-abc", "calib-abc123", "stale-file"],
      left: ["bbx-chat-session-0123abcd.id", "fresh-file", "locked", "made-today"],
    },
  );
  // The symlink's target is never touched.
  t.check(readdirSync(fresh), []);
});

// ## An idle tree with read-only directories is still removed
//
// git-annex makes its object directories read-only. A recursive delete
// cannot unlink inside them, so a leftover annex temp repo failed the
// disk-hygiene sweep every day; the sweep gives the owner write permission and
// retries.
void test("An idle tree with read-only directories is still removed", async (t) => {
  const root = devTempRoot(scratchHome(t));
  ensureDevTempRoot(root);
  const now = Date.now();
  const old = (now - 10 * 24 * 60 * 60 * 1000) / 1000;
  const objects = join(root, "bbx-annex-bytes-x", ".git", "annex", "objects", "ab");
  mkdirSync(objects, { recursive: true });
  writeFileSync(join(objects, "SHA256E-s1--x.jpg"), "x");
  chmodSync(join(objects, "SHA256E-s1--x.jpg"), 0o444);
  chmodSync(objects, 0o555);
  t.teardown(() => {
    try {
      chmodSync(objects, 0o755);
    } catch (e) {
      // Gone once the sweep worked; anything else is a real failure.
      if (!(e instanceof Error && "code" in e && e.code === "ENOENT")) throw e;
    }
  });
  for (const p of [join(objects, "SHA256E-s1--x.jpg"), objects, join(root, "bbx-annex-bytes-x", ".git", "annex", "objects"), join(root, "bbx-annex-bytes-x", ".git", "annex"), join(root, "bbx-annex-bytes-x", ".git"), join(root, "bbx-annex-bytes-x")]) utimesSync(p, old, old);

  const removed = sweepDevTempRoot({ now, dryRun: false, root });
  t.check({ removed, left: readdirSync(root) }, { removed: ["bbx-annex-bytes-x"], left: [] });
});

// ## The sweep never creates the root, and refuses one that is not private
void test("The sweep never creates the root, and refuses one that is not private", async (t) => {
  const absent = devTempRoot(scratchHome(t));
  const linkedHome = scratchHome(t);
  const linked = devTempRoot(linkedHome);
  mkdirSync(join(linkedHome, ".cache", "beebox"), { recursive: true });
  symlinkSync(linkedHome, linked);
  let refusal = "(none)";
  try {
    sweepDevTempRoot({ now: Date.now(), dryRun: false, root: linked });
  } catch (e) {
    refusal = e instanceof Error ? e.message.replace(/^dev temp root \S+: /u, "") : String(e);
  }
  t.check({ absent: sweepDevTempRoot({ now: Date.now(), dryRun: false, root: absent }), refusal }, { absent: [], refusal: "is a symlink" });
});
