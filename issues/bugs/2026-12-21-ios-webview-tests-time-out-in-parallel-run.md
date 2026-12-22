---
title: "bin/apple-test --ios: the web view bridge tests time out when parallel simulator clones load the machine"
workstream: unattached
area: ios
filed-by: agent
discovered-by: agent
discovered-in: worktree-figure-point-select — running the full iOS suite before a report (2026-12-21)
---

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

## 2026-12-22: the same runs slowed other checks

The load also reached work outside the iOS suite:

- `recipe-plugin-cooking/20261222T024901Z-implemented.md`: a `test:changed` run
  took 26 minutes while simulators ran, and two tests timed out that pass alone.
  Both workstreams' transcripts show that run and a `bin/apple-test --ios` run
  in `figure-point-select` starting at the same time.
- `figure-point-select/20261222T014137Z-implemented.md`: browser checks beside
  the simulator tests ran at load averages of 116–158, and a state save timed
  out.

`bin/apple-test.ts` takes none of the machine-wide slots that whole-tree lint,
typecheck and test runs share (`bin/with-slot.ts`). A cap on simulator clones
helps both problems; holding a slot during `--ios` is a second option.
