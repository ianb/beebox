---
title: "A figure has no sanctioned way to know today's date"
workstream: canvas-brushes
area: canvas-loop
labels: [production, canvas-loop]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
resolution: implemented
---

**Closed (implemented, 2026-11-29):** a16a5c956, 3ae42295f: u.today in init/update; browser local date fixed at mount, headless --date; bbx figure run --date (af8832493).

A figure that opens in the real season for today's date must read the date. canvas-loop disables the clock inside a sketch so runs stay deterministic: `Math.random`, `Date.now`, `performance.now`, and argless `new Date()` throw a `DeterminismError` (`canvas-loop/README.md:34-36`; `canvas-loop/src/headless/tea-runtime/guards.ts:59-74`). The box agent read the date in the page-mount code, outside the sketch's `init`/`update`/`draw`. That may break the determinism rule, and no document says it is allowed.

Two runs of one sketch must give the same frames, so a date that the page reads cannot enter the sketch unless it arrives as an input the run records. The question is where that input lives: a mount option or param that the headless run also takes, a `figure` field the host fills, or a documented rule that the page may read the date and pass it as a param.

Not obvious: a headless `bbx figure run` on another day gives different frames for the same card if the date is an input that defaults to "today". The input needs a pinned value for transcripts and tests.
