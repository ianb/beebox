---
title: "test/deploy/figure-gpu.test.ts fails on main: beebox does not declare dapple's new marked dependency"
workstream: small-fixes-dec18
area: beebox
labels: [test-failure]
filed-by: agent
discovered-by: agent
discovered-in: knip-sweep schedule run 20261202-081931 — full suite before landing
resolution: implemented
---

**Closed (implemented, 2026-12-18):** Already fixed on main: beebox/package.json declares marked 18.2.1, matching dapple; the test passes.

`beebox/test/deploy/figure-gpu.test.ts` checks that beebox declares every
runtime dependency of dapple at the same version, so that a packed install
can run figures. Commit ad181ee4b (dapple HTML layer, 2026-11-27) added
`marked` `18.2.1` to `dapple/package.json`. `beebox/package.json` does not
declare it, so both checks in the test fail:

- the key list is `["@napi-rs/canvas", "marked", "webgpu", "yaml"]`, not the
  expected three;
- `marked` is `18.2.1` in dapple and `undefined` in beebox.

The failure reproduces in the main checkout at d9d6a02a3.

Fix: decide whether `bbx figure run` loads dapple's HTML layer. If it does,
add `"marked": "18.2.1"` to beebox's dependencies and the test's expected list.
If it does not, the test's notion of "runtime dependency" needs narrowing.

**2026-12-18:** no longer fails. `npx tap test/deploy/figure-gpu.test.ts` passes on main at `af26dc323`; `beebox/package.json` declares `"marked": "18.2.1"`, the same version as dapple. Ready to close.
