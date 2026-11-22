// # Launch options are hoisted into env vars
//
// agent-browser reads launch options only when its browser starts, and
// bin/browse's cookie step starts it before an `open` runs, so the flags must
// reach every child through their env vars (src/launch-options.ts).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { fitSessionName, hoistLaunchOptions, withMutedAudio } from "../src/launch-options.ts";

// Flags come out wherever they sit, before or after the subcommand; the rest
// keeps its order.
void test("Launch options leave the args and become env assignments.", async (t) => {
  t.check(hoistLaunchOptions(["--headed", "open", "/chats", "--args", "--use-fake-ui-for-media-stream"], {}), {
    args: ["open", "/chats"],
    env: { AGENT_BROWSER_HEADED: "true", AGENT_BROWSER_ARGS: "--use-fake-ui-for-media-stream" },
    flags: ["--headed", "--args"],
  });
});

// A boolean takes an explicit `true`/`false` when one follows, and nothing else.
void test("A boolean consumes only a following true or false.", async (t) => {
  t.check(hoistLaunchOptions(["open", "/", "--headed", "false"], {}).env, { AGENT_BROWSER_HEADED: "false" });

  t.check(hoistLaunchOptions(["--ignore-https-errors", "open", "/"], {}).args, ["open", "/"]);
});

// Repeatable options join with commas, after any value the env already has
// (bin/browse puts the Clerk extension there).
void test("A repeatable option appends to the env's own value.", async (t) => {
  const hoisted = hoistLaunchOptions(["open", "/", "--extension", "a", "--extension", "b"], { AGENT_BROWSER_EXTENSIONS: "clerk" });

  t.check(hoisted.env, { AGENT_BROWSER_EXTENSIONS: "clerk,a,b" });
});

void test("A value option without its value is refused.", async (t) => {
  await t.checkThrows(() => hoistLaunchOptions(["open", "/", "--args"], {}), "BrowseConfigError: --args requires a value");

  await t.checkThrows(() => hoistLaunchOptions(["open", "/", "--proxy", ""], {}), "BrowseConfigError: --proxy requires a value");
});

// The profile is bin/browse's: each worktree and session has its own.
void test("--profile is refused.", async (t) => {
  await t.checkThrows(
    () => hoistLaunchOptions(["open", "/", "--profile", "x"], {}),
    "BrowseConfigError: --profile is not supported: bin/browse gives each worktree and --session its own profile; use --session <name>",
  );
});

// A flag that would attach bin/browse to another browser (the person's own
// Chrome, a cloud provider, an iOS device) is refused: the wrapper would seed
// that browser with the browse key.
void test("Options that attach to another browser are refused.", async (t) => {
  await t.checkThrows(
    () => hoistLaunchOptions(["--auto-connect", "open", "/"], {}),
    "BrowseConfigError: --auto-connect is not supported: bin/browse drives its own local browser, and seeds it with the browse key",
  );
});

// `--state` stays put: it is also `wait`'s option (`wait "#x" --state hidden`).
void test("wait --state is not taken for a launch option.", async (t) => {
  t.check(hoistLaunchOptions(["wait", "#spinner", "--state", "hidden"], {}), {
    args: ["wait", "#spinner", "--state", "hidden"],
    env: {},
    flags: [],
  });
});

// The agent's browser always launches muted (a sketch's click sounds played
// through the developer's speakers). The flag joins with the separator the
// value already uses: upstream splits on newlines, or on a comma before a flag.
void test("withMutedAudio adds --mute-audio once, in the value's own format", async (t) => {
  t.check([undefined, "", "--a", "--a,--disable-features=X,Y", "--a\n--b", "--a,--mute-audio"].map((v) => withMutedAudio(v)), [
    "--mute-audio",
    "--mute-audio",
    "--a,--mute-audio",
    "--a,--disable-features=X,Y,--mute-audio",
    "--a\n--b\n--mute-audio",
    "--a,--mute-audio",
  ]);
});

// ## A session name too long for this worktree's socket path is shortened, the same way every time
//
// The socket is `<socket dir>/<name>.sock`, at most 103 bytes. theme-check's
// `theme-check-<pid>-<run>-<n>` failed in the `opencode-browse-research`
// worktree at 104 bytes (2026-11-22).
void test("A session name too long for this worktree's socket path is shortened, the same way every time", async (t) => {
  const socketDir = "/srv/example-home/.cache/beebox/browse/opencode-browse-research/socket"; // A 17-byte home, as on the dev Mac.
  const long = "theme-check-74505-01c171d5-1";
  const fitted = fitSessionName(long, socketDir);
  const sibling = fitSessionName("theme-check-74505-01c171d5-2", socketDir);
  t.check(
    {
      short: fitSessionName("default", socketDir),
      fitted,
      socketBytes: Buffer.byteLength(`${socketDir}/${fitted}.sock`),
      stable: fitSessionName(long, socketDir) === fitted,
      siblingsApart: sibling !== fitted,
      roomyDir: fitSessionName(long, "/s"),
    },
    {
      short: "default",
      fitted: "theme-check-74505-21fef9bb",
      socketBytes: 102,
      stable: true,
      siblingsApart: true,
      roomyDir: long,
    },
  );
});

// ## A socket directory with no room for any session name is an error, not a silent truncation
void test("A socket directory with no room for any session name is an error, not a silent truncation", async (t) => {
  let message = "(no error)";
  try {
    fitSessionName("tour-x", `/${"d".repeat(9)}/${"d".repeat(82)}`);
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  t.check(message, `the browser socket directory leaves no room for a session name (4 bytes): /${"d".repeat(9)}/${"d".repeat(82)}`);
});
