# Scheduled reads in the shared browser: measurement

Date: 2026-12-10. Status: dated snapshot. It feeds Track F and step 12 of
[the web data sources plan](../../beebox/docs/plans/web-data-sources.md).

## What was measured

A scheduled command drove the box's shared browser to read a page. The run
used a disposable test box (the worktree's own clone of `test1`), a laptop
dev machine (macOS, Apple silicon), the pinned agent-browser 0.39.2 and its
Chrome for Testing 150 (`~/.agent-browser/browsers/`), and the dev router
waking the worktree's server. Pages: a static HTML file served from
localhost, and `https://example.com/`. No logins, accounts or other sites.

Setup: one schedule card, `measure-browser-source`, with `runs:` pointing at a
shell script. The script ran `bbx browser tab new --label source-measure
<url>`, `bbx browser get text body`, `bbx browser tab list` and `bbx browser
tab close source-measure`, and logged each command with its time. It ran
from `bbx tick --script measure-browser-source --force --json` in the box
directory. The card was removed afterward.

## 1. Unattended run

Observed: it works with no chat session. I opened no chat, and none of the
four commands needs one (`bbx browser ask` does, and was not used).

Commands and output from the first cold run (browser not running):

```
$ bbx browser tab new --label source-measure http://127.0.0.1:<port>/page.html
✓ Source measure page
  http://127.0.0.1:<port>/page.html                         (3225 ms)
$ bbx browser get text body
--- AGENT_BROWSER_PAGE_CONTENT nonce=... origin=http://127.0.0.1:<port>/page.html ---
Static fixture

Marker text: alpha-bravo-charlie
--- END_AGENT_BROWSER_PAGE_CONTENT nonce=... ---                (246 ms)
$ bbx browser tab list
  [t1] about:blank - about:blank
→ [t2] source-measure 127.0.0.1:<port>/page.html - http://127.0.0.1:<port>/page.html   (244 ms)
$ bbx browser tab close source-measure
✓ Tab [t2] closed                                              (252 ms)
```

Two failures came first. Both are facts a recipe author needs.

1. The scheduled command needs the box's server to be running. With no
   server, `tick` gave the child no `BBX_SERVER_URL` or `BBX_BOX_NAME`, and
   the command failed with this text, verbatim:
   `bbx browser: BBX_SERVER_URL and BBX_BOX_NAME must be set (run it from a box agent's shell)`.
   With the server up (a request through the router woke it), `tick` supplied
   both variables from the server's `.beebox/serve-endpoint.json`, plus
   `BBX_AGENT_TOKEN`, and the exec route accepted the bearer. Code reading:
   `src/core/script-env/core.ts:167` provisions the token; the URL comes from
   `boxPublicUrl` in the same file.
2. `--force` did not run a disabled card: `"reason": "disabled (enabled: false)"`.
   The card needed `enabled: true`. It had no `cron` or `at`, so it never came
   due on its own.

Also observed: on success, `tick --json` reports only `status: ran` and
`durationMs`. The command's own output is not in it, so a recipe must write
its own result. The box's tick also committed the card to the box's git
history ("Tick: housekeeping"); I reset that commit afterward.

## 2. Interference with a person's tab

Method: I opened `https://example.com/` in a tab labeled `person`, made it
the active tab, ran the scheduled read, then listed tabs (`bbx browser tab
list`, which marks the active tab with an arrow), read the URL (`get url`)
and asked the page for `document.visibilityState` and `document.hasFocus()`
(`eval`). The stand-in tab was driven through the same `bbx browser` path,
because a person's dashboard session was not available.

| Case before the run | During the run | After the run |
|---|---|---|
| A. `person` (t2) active, newest tab | Active tab was the source tab (t3) | `person` active again; URL unchanged |
| B. t1 (about:blank) active, `person` (t2) open | Not listed | t2 active. The active tab changed from t1 to t2 |
| C. `person` (t2) active, newer tab `other` (t5) open | Active tab was the source tab (t6) | `other` (t5) active. The active tab changed from t2 to t5 |

Observations:

- A source run makes its own tab the active tab. `tab new` switches to it.
- Closing the active tab activates the most recently opened remaining tab,
  not the tab that was active before the run (cases B and C).
- The person's tab URL never changed. In case B the page reported
  `visibilityState: visible` and `hasFocus: true` after the run. No download
  prompt appeared. I tested no download.
- The active tab was not the person's for about 1 second per warm run
  (the in-run `tab list` in case A shows it).

Inference: the dashboard's live view most likely follows the active tab, so
a person watching it would see the view switch for that second, and in cases
B and C would stay on the wrong tab afterward. I did not open the dashboard
to confirm this. Input typed during the second would go to the source tab
(inference).

Not tested: a mitigation where the run records the active tab first and
switches back with `bbx browser tab <id>` before it exits. `tab <ref>` works
(I used it for setup).

Presence signal: confirmed, none that a scheduled run can read. I searched
`src/core/browser` and `src/webapp/routes/browser` for presence, viewer,
subscribers, attached and stream. The only place that sees a person's
viewing is the stream bridge, which keeps per-connection state only
(`src/webapp/routes/browser/proxy/stream-bridge.ts:52-56`, local variables
in `bridgeStream`) and exposes no count or flag. The exec route and the
command server (`src/core/browser/host-process/command-server.ts`) take no
input about viewers.

## 3. Cost

Process set: the agent-browser daemon that parents Chrome, the Chrome main
process, and all its descendants (GPU, network, service, renderers), plus the
crashpad handlers. I found them with `ps -axo pid,ppid,rss,command`,
selecting command lines that contain the box's profile directory
(`~/.local/share/beebox/browser/<key>/profile`), then summing resident set
size (RSS). Chrome processes of other worktrees were excluded. RSS counts
shared pages once per process, so the sum overstates real use. Treat it as an
upper bound.

Memory, each reading taken 5 seconds after the last tab opened, from a
baseline of one `about:blank` tab and no source tabs, source tabs on the
static page:

| Source tabs | Processes | Renderers | Summed RSS (MB) |
|---|---|---|---|
| 0 | 11 | 6 | 998 |
| 1 | 12 | 7 | 1050 |
| 3 | 14 | 9 | 1328 |
| 6 | 17 | 12 | 1575 |
| 0 again (after closing all 6) | 11 | 6 | 924 |

This is about 80 to 140 MB per added tab on this fixture, and about 1 GB for
the idle browser. An earlier series with an extra `example.com` tab open
gave 1120, 1231, 1416 and 1809 MB. Plan [shared-browser](../../beebox/docs/plans/shared-browser.md)
recorded 373 MB (one tab) and 688 MB (three tabs) on the unit host. The
laptop numbers are higher; the cause is not established (macOS RSS
accounting is one candidate).

Time, wall clock, one scheduled read of four commands:

| Run | Browser state | `tick` duration | Notes |
|---|---|---|---|
| Cold | Not running (server just reloaded) | 4146 ms | `tab new` 3225 ms; the other three about 250 ms each |
| Cold, first ever | Not running, server just woken | 6116 ms | Included the server's browser-host start |
| Warm | Running | 1193, 1217, 1251 ms | Each command about 250 ms; opening extra tabs 270 to 780 ms |

Cold start is about 3 seconds more than a warm run. I did not get an
idle-timeout cold start. The code sets `AGENT_BROWSER_IDLE_TIMEOUT_MS` to
1800000 (30 minutes) at `src/core/browser/host-process/agent-browser.ts:65`, and I
did not wait for it. I got cold starts another way: the dev server restarted
several times while the other agent edited source files. Each restart logged
`stopping: SIGTERM` and `agent-browser --session box close` in the browser
host log, which closed the browser and every tab in it (observed at
22:18:53 and 22:20:11 UTC). Inference from the code
(`src/core/browser/host-process/run.ts:141-145`): any engine restart on
production, such as a deploy, closes the browser the same way.

## 4. Concurrency (code reading, plus one test)

Code reading:

- One profile and one session. `BOX_BROWSER_SESSION = "box"`
  (`src/core/browser/paths.ts:29`), `AGENT_BROWSER_SESSION` and
  `AGENT_BROWSER_PROFILE` are fixed in
  `src/core/browser/host-process/agent-browser.ts:58-59`, and the exec route
  refuses flags that pick another one (`src/core/browser/exec-args.ts`).
- Commands from separate callers run in parallel. The command server only
  serializes the session-start check (`command-server.ts:138-145`); each
  command then spawns its own agent-browser process (`command-server.ts:185`).
  Nothing queues the commands themselves.
- A tab label names a tab. It does not scope later commands to that tab.
  Commands such as `get text body` act on the session's active tab.

Observation (the test): I opened tab `run-a` on the fixture page, then tab
`run-b` on `https://example.com/`, then ran `get text body` as run A would. It
returned the example.com text from tab B:
`This domain is for use in documentation examples without needing permission...`.
Two overlapping reads therefore return each other's pages. The README of the
pinned agent-browser describes a `--pin-tab` flag that binds a session to its
tab, for separate sessions; the box uses one session, and I did not test it.

## Not measured

- Production. I did not check whether the browser is installed there; the
  plan's own note says that is a separate read-only check. The unit host
  looks for `/opt/beebox-browser/chrome`
  (`src/core/browser/install.ts`).
- Real sites, logged-in pages, bot checks, downloads, dialogs.
- A person's actual dashboard session. The person's tab was a stand-in driven
  through `bbx browser`, so I did not observe what the dashboard shows.
- A cold start after the 30-minute idle timeout.
- Long-running tabs, and memory over hours.
- The unit host's memory limit (`MemoryMax=2G` in the plan) against these
  laptop numbers.
- Whether switching back to the person's tab avoids the disturbance.

## Recommendation against step 12

Verdict: go for building Track F's chunk, with the limits below, and one
condition: a run restores the active tab. Without that condition, the second
criterion fails.

1. Works unattended: yes. Evidence: the cold run and three warm scheduled runs
   above completed with exit 0 and returned the page text, with no chat
   session. It needs the box's server running (section 1).
2. Does not disturb a person's active tab: not by itself. Evidence: cases B
   and C in section 2 changed the active tab, and every run moves it for
   about 1 second. The person's page, URL and focus state did not change.
   The restore step is untested, and a person is not protected from the
   1-second switch. Conclusion for the plan: a browser source needs the
   restore step and a test of it before it ships, and the first
   release should say that a person's live view can flicker.
3. Memory and time acceptable: yes for one run at a time. Evidence: one warm
   read is about 1.2 seconds, a cold one about 4 seconds, and six tabs added
   about 580 MB on the laptop (upper bound). Each added tab costs about
   80 to 140 MB, so tab count is the lever.

Conservative limits supported by the evidence:

- One browser source run at a time. Concurrent runs read each other's pages
  (section 4), so `lock-group: browser` is required, not optional.
- Close the source tab at the end of every run, including on failure. One tab
  per run, never six in parallel.
- Record the active tab at the start (`tab list`) and switch back to it before
  exit. Label the person's tab too if it can be labeled; the arrow marker is
  the source of truth.
- A cadence floor of one hour (the plan's figure) is consistent with these
  numbers; the cost per run is small, so the floor guards against
  interference more than memory.
- Treat a missing server or a closed browser (restart) as an infrastructure
  error with no site blamed, as the plan says. A run after a restart pays the
  3-second cold start.
- Check production's browser install, read-only, before any code ships.

## Decision taken from this note (2026-12-10)

The plan's implementing session read the recommendation above and decided
**no-go for this release**. The browser route (Track F's chunk) is not
built. Reasons:

- Criterion 2 fails as measured. The untested restore step would put the
  active tab back after a run; it would not stop the one-second switch.
- Browser commands act on the active tab, and a label does not scope them
  (section 4). A person who switches tabs during a run makes the run's
  `get text` read the person's page. That is wrong data in a source's
  store, which the restore step does not address.
- The boxholder's instruction for this track was to be conservative.

What would change the decision: browser commands that name the tab they act
on (or a separate browser context for scheduled runs), then a repeat of
section 2 with a person's tab active. The follow-up is filed as
`issues/features/2026-12-10-sources-browser-route.md`.
