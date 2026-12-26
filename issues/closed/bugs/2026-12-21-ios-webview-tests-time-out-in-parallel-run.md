---
title: "bin/apple-test --ios: the web view bridge tests time out when parallel simulator clones load the machine"
workstream: bug-burn-down
area: ios
filed-by: agent
discovered-by: agent
discovered-in: worktree-figure-point-select — running the full iOS suite before a report (2026-12-21)
resolution: implemented
---

**Closed (implemented, 2026-12-26):** `bin/apple-test --ios` now runs the suite on one simulator instead of parallel clones. The full suite passed once at a load average of about 100.

`ChatWebViewBridgeTests` loads pages in a real `WKWebView` and waits 20 seconds
for each (`ios-app/BeeBoxTests/ChatWebViewBridgeTests.swift`,
`wait(for: [done], timeout: 20)`). `bin/apple-test --ios` lets Xcode run the
suite on several simulator clones at once. The clones raised the load average
to between 140 and 400, and the page loads passed 20 seconds.

On 2026-12-21, of four full runs one passed, two failed
`testRealBoxOriginsMatchHowAPairedURLIsSpelledFromDocumentStart`, and one failed
that test and the other three `testReal…` tests. The class run alone with
`-parallel-testing-enabled NO` passed both times, the second in 8 seconds. The
branch did not change `ChatWebView`. Other sessions were also using the machine.

Possible fixes: `-parallel-testing-enabled NO`, or a low
`-maximum-parallel-testing-workers`, in `bin/apple-test.ts`. Compare the total
time: one parallel run took over 10 minutes.

## 2026-12-22: other checks were slow during these runs

Checks outside the iOS suite were slow or timed out at the same times. Other
sessions also used the machine, so the cause is not isolated:

- `recipe-plugin-cooking/20261222T024901Z-implemented.md`: a `test:changed` run
  took 26 minutes while simulators ran, and two tests timed out that pass alone.
  Both workstreams' transcripts show that run and a `bin/apple-test --ios` run
  in `figure-point-select` starting at the same time.
- `figure-point-select/20261222T014137Z-implemented.md`: browser checks beside
  the simulator tests ran at load averages of 116–158, and a state save timed
  out.

`bin/apple-test.ts` takes none of the machine-wide slots that whole-tree lint,
typecheck and test runs share (`bin/with-slot.ts`). Test whether a cap on
simulator clones helps these checks too; holding a slot during `--ios` is a
second option.

## 2026-12-25: a serial option was asked for

`code-accounting-survey/20261223T223402Z-implemented.md`: simulator runs were
slow and flaky under parallel load, and the timeouts looked like regressions. It
asks for a `--serial` flag on `bin/apple-test`.
