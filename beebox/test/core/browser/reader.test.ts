// # The page reader: one public page, after its scripts ran
//
// plan:web-data-sources, Track F. A scheduled source reads a script-built
// page in a browser of its own, so the person's tab in the box browser is
// never moved or read. One read is open, wait for the network, an optional
// wait for a selector, one eval, and always a close.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import type { ExecReply } from "../../../src/core/browser/command-socket.js";
import { browserPaths } from "../../../src/core/browser/paths.js";
import { parseReaderPage, READ_REQUEST, readerEnv, readPage, type ReaderRun } from "../../../src/core/browser/reader.js";

const OK: ExecReply = { exitCode: 0, stdout: "", stderr: "" };
const page = (value: unknown): ExecReply => ({ exitCode: 0, stdout: `${JSON.stringify(JSON.stringify(value))}\n`, stderr: "" });

/** A reader whose commands answer from `replies`, keyed by the first argument (and the second, for `wait`). */
function fakeRun(replies: Record<string, ExecReply>): { run: ReaderRun; calls: string[] } {
  const calls: string[] = [];
  const run: ReaderRun = (args) => {
    const key = args[0] === "wait" && args[1] === "--load" ? "idle" : (args[0] ?? "");
    calls.push(key === "eval" ? "eval" : args.join(" "));
    return Promise.resolve(replies[key] ?? OK);
  };
  return { run, calls };
}

void test("A read opens the page, waits, reads it and closes the browser", async (t) => {
  const { run, calls } = fakeRun({ eval: page({ url: "https://shop.example/classes", status: 200, html: "<!DOCTYPE html><html></html>" }) });
  t.check(await readPage(run, { url: "https://shop.example/classes", waitFor: ".class" }), {
    ok: true, url: "https://shop.example/classes", status: 200, html: "<!DOCTYPE html><html></html>",
  });
  t.check(calls, ["open https://shop.example/classes", "wait --load networkidle", 'wait --fn document.querySelector(".class") !== null', "eval", "close"]);
});

// A page that polls its server never goes idle; its content is there all the same.
void test("A page that never goes idle is still read", async (t) => {
  const { run, calls } = fakeRun({
    idle: { exitCode: 124, stdout: "", stderr: "stopped\n" },
    eval: page({ url: "https://shop.example/", status: 200, html: "<html></html>" }),
  });
  t.check(await readPage(run, { url: "https://shop.example/" }), { ok: true, url: "https://shop.example/", status: 200, html: "<html></html>" });
  t.check(calls, ["open https://shop.example/", "wait --load networkidle", "eval", "close"]);
});

void test("Each failure names its step, and the browser is closed after every one", async (t) => {
  const failed: ExecReply = { exitCode: 1, stdout: "", stderr: "✗ Navigation failed: net::ERR_NAME_NOT_RESOLVED\n" };
  const open = fakeRun({ open: failed });
  t.check(await readPage(open.run, { url: "https://gone.example/" }), { ok: false, step: "open", detail: "✗ Navigation failed: net::ERR_NAME_NOT_RESOLVED" });
  t.check(open.calls, ["open https://gone.example/", "close"]);
  // The site was never reached: the daemon did not answer, or Chrome did not start. That is the reader's failure, not the site's.
  const daemon = fakeRun({ open: { exitCode: 1, stdout: "", stderr: "✗ Invalid response: EOF while parsing a value at line 1 column 0\n" } });
  t.check(await readPage(daemon.run, { url: "https://shop.example/" }), { ok: false, step: "reader", detail: "✗ Invalid response: EOF while parsing a value at line 1 column 0" });
  // A page that does not load in time is the site's.
  const slow = fakeRun({ open: { exitCode: 124, stdout: "", stderr: "stopped\n" } });
  t.check(await readPage(slow.run, { url: "https://shop.example/" }), { ok: false, step: "open", detail: "stopped" });

  const wait = fakeRun({
    wait: { exitCode: 124, stdout: "", stderr: "stopped\n" },
    eval: page({ url: "https://shop.example/", status: 200, html: "<html></html>" }),
  });
  t.check(await readPage(wait.run, { url: "https://shop.example/", waitFor: ".class" }), { ok: false, step: "wait-for", detail: '".class" did not appear within 20 s' });
  t.check(wait.calls, ["open https://shop.example/", "wait --load networkidle", 'wait --fn document.querySelector(".class") !== null', "eval", "close"]);

  const cut = fakeRun({ eval: { exitCode: 0, stdout: '"{\\"url\\":\\"https://sh\n[truncated]\n', stderr: "" } });
  t.check(await readPage(cut.run, { url: "https://shop.example/" }), {
    ok: false, step: "read", detail: "the page is over the 20 MB limit, or the browser's answer was not readable",
  });
  t.check(cut.calls, ["open https://shop.example/", "wait --load networkidle", "eval", "close"]);
});

// A 503 page has no item to wait for. Reported as a missing selector it would read as
// "the page changed" and start a recipe repair (cross-model review, 2026-12-11).
void test("An error page is returned with its status, not as a missing selector", async (t) => {
  const { run } = fakeRun({
    wait: { exitCode: 124, stdout: "", stderr: "stopped\n" },
    eval: page({ url: "https://shop.example/", status: 503, html: "<html>Back soon</html>" }),
  });
  t.check(await readPage(run, { url: "https://shop.example/", waitFor: ".class" }), { ok: true, url: "https://shop.example/", status: 503, html: "<html>Back soon</html>" });
});

// The browser dashboard listens on this machine; a public page must not send the reader there.
void test("A public page that redirects to a local address is not read", async (t) => {
  const local = page({ url: "http://127.0.0.1:4848/", status: 200, html: "<html>dashboard</html>" });
  t.check(await readPage(fakeRun({ eval: local }).run, { url: "https://shop.example/" }), {
    ok: false, step: "open", detail: "the page redirected to a local address (http://127.0.0.1:4848/)",
  });
  // A local page asked for by name is read: a dev site, a test.
  t.check(await readPage(fakeRun({ eval: local }).run, { url: "http://localhost:4848/" }), { ok: true, url: "http://127.0.0.1:4848/", status: 200, html: "<html>dashboard</html>" });
});

void test("Output that is cut off or another shape is not a page", (t) => {
  t.check(parseReaderPage(page({ url: "https://a.example/", status: 0, html: "<html></html>" }).stdout), { url: "https://a.example/", status: 0, html: "<html></html>" });
  t.check(parseReaderPage(page({ url: "https://a.example/", html: "<html></html>" }).stdout), null);
  t.check(parseReaderPage('"not json inside"'), null);
  t.end();
});

// The reader must never hold the box browser's logins, and the dashboard lists only the box's socket directory.
void test("The reader has its own session, sockets and profile", (t) => {
  const paths = browserPaths({ boxRoot: "/Users/me/boxes/kitchen", stateDir: "/Users/me/.local/share/beebox" });
  const env = readerEnv({ AGENT_BROWSER_SESSION: "box", AGENT_BROWSER_SOCKET_DIR: paths.socketDir, AGENT_BROWSER_PROFILE: paths.profile, HOME: "/Users/me" }, paths);
  t.check(env, {
    AGENT_BROWSER_SESSION: "read",
    AGENT_BROWSER_SOCKET_DIR: "/Users/me/.local/share/beebox/browser/9cdeb62e/rs",
    AGENT_BROWSER_PROFILE: "/Users/me/.local/share/beebox/browser/9cdeb62e/reader-profile",
    AGENT_BROWSER_DOWNLOAD_PATH: "/Users/me/.local/share/beebox/browser/9cdeb62e/reader-profile/downloads",
    AGENT_BROWSER_IDLE_TIMEOUT_MS: "60000",
    HOME: "/Users/me",
  });
  t.end();
});

void test("A read asks for an http or https page", (t) => {
  t.check(READ_REQUEST.safeParse({ url: "https://shop.example/classes", waitFor: ".class" }).success, true);
  t.check(READ_REQUEST.safeParse({ url: "file:///etc/passwd" }).success, false);
  t.check(READ_REQUEST.safeParse({ url: "https://shop.example/", profile: "/x" }).success, false);
  // A selector is passed to agent-browser as an argument: one that reads as a flag could pick the box browser's profile.
  t.check(READ_REQUEST.safeParse({ url: "https://shop.example/", waitFor: "--profile=/box/profile" }).success, false);
  // agent-browser reads a number as a delay in milliseconds.
  t.check(READ_REQUEST.safeParse({ url: "https://shop.example/", waitFor: "5000" }).success, false);
  t.end();
});
