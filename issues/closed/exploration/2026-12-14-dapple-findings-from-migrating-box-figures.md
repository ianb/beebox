---
title: "dapple: messages and gaps met while migrating 33 box figures to the December 2026 API"
workstream: bug-burn-down
area: dapple
labels: [dapple]
filed-by: agent
discovered-by: agent
discovered-in: worktree-dapple-migration — figure migration workers, 2026-12-14
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/14

Findings from five agents that migrated 33 figures. Each is a place where an agent lost time or could have shipped a wrong figure. Two were fixed upstream on 14 December 2026 and are no longer listed: `fontWeight` now takes `"normal"`, and the literal-type error for `accepts` names the field and its type. The rest are open.

Silent changes with no diagnostic:

- An angle still in radians, and a `group` that needs `isolate: true`. Only a pixel comparison shows them.
- A figure with no `export const size` runs at 400×300.
- A scripted `mouseup` that `pointer: ["down"]` does not declare fails the run, with a clear message, but no migration guide says scripts need the lines removed.
- `strokeMiterlimit` 4 in place of 10 changed three figures at sharp corners.
- A figure with only button params has a `Msg` that is only the button; old guards on `msg.type` are dead code.

Messages that mislead:

- A `clip` or group body written as a statement callback gets `() => void is not assignable to Drawing` with no hint; only the `draw` export gets the "drawing calls as statements" hint.

API gaps:

- Select options must be literals in `accepts`, so a figure that lists the embed link's value first builds its module in its factory (Bee Box mounts a factory's module for this case).
- A figure cannot choose its size from params. Five figures build their module in the factory for this.

A warning that conflicts with exact comparison: the run warns `draw rebuilt the same N nodes… Keep art that does not change in a d.symbol`. Wrapping static text and shapes in `d.symbol` changed about 9,400 pixels per capture in one figure. `docs/draw-symbols.md` does not say a symbol can differ from the same nodes drawn inline.

Transcript changes that a comparison meets: pointer lines no longer print the click count (`×N`), and the "picture … no kept image" hint, which used to cause a capture, is gone.
