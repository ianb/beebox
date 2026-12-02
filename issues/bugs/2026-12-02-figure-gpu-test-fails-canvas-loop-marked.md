---
title: "test/deploy/figure-gpu.test.ts fails on main: beebox does not declare canvas-loop's new marked dependency"
workstream: unattached
area: beebox
labels: [test-failure]
filed-by: agent
discovered-by: agent
discovered-in: knip-sweep schedule run 20261202-081931 — full suite before landing
---

`beebox/test/deploy/figure-gpu.test.ts` checks that beebox declares every
runtime dependency of canvas-loop at the same version, so that a packed install
can run figures. Commit ad181ee4b (canvas-loop HTML layer, 2026-11-27) added
`marked` `18.2.1` to `canvas-loop/package.json`. `beebox/package.json` does not
declare it, so both checks in the test fail:

- the key list is `["@napi-rs/canvas", "marked", "webgpu", "yaml"]`, not the
  expected three;
- `marked` is `18.2.1` in canvas-loop and `undefined` in beebox.

The failure reproduces in the main checkout at d9d6a02a3.

Fix: decide whether `bbx figure run` loads canvas-loop's HTML layer. If it does,
add `"marked": "18.2.1"` to beebox's dependencies and the test's expected list.
If it does not, the test's notion of "runtime dependency" needs narrowing.
