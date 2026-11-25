---
title: "box: figures declare the keys they want; the figure container shows and routes key engagement (replaces hidden DOM focus)"
workstream: canvas-brushes
area: frontend
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-canvas-brushes — the cavern saucer game, where space paged the screen down (2026-11-24)
resolution: implemented
---

**Closed (implemented, 2026-11-25):** Resolved for canvas-loop figures by the figure-keys branch (see implemented plan). Other figure types deferred to 2026-11-24-figure-keys-other-figure-types, which stays open.

Direction agreed in discussion. Plan for canvas-loop figures: `beebox/docs/implemented-plans/canvas-loop-figure-keys.md`. Other figure types are deferred to `issues/features/2026-11-24-figure-keys-other-figure-types.md`.

The problem: whether keys reach an interactive figure depends on DOM focus, which is invisible and moves with any click elsewhere. In the cavern game, space paged the screen down. The boxholder: "I hate opaque and fragile keyboard focus issues."

Direction from the discussion (boxholder's points quoted):
- **Keys are allocated.** A figure declares the keys it uses. "Some of course also belong to the site, like space means pagedown": the site owns space, Tab, Esc and browser shortcuts, and a figure borrows its declared keys only while engaged.
- **Three visible states.** "If there's nothing that uses a keyboard, 'focus' shouldn't mean anything": a figure with no keys shows nothing and is never engaged. "'Wants keys but is unfocused' probably has to be a visible state, so it's clear": a dim chip says what to do ("Space ↑ to fly"; it may also carry non-key hints). Engaged: the shared engaged style, with the chip bright.
- **One common style,** distinct from the browser focus outline, set by CSS variables so a theme can override it.
- **A container feature.** The box's figure container owns engagement, the style, the chip and the key routing, for every figure type. "Ideally canvas-loop would be able to export the keys, where another figure type might not be able to communicate that": canvas-loop exports its keys statically, as it does params. A figure type that cannot declare them gets the generic treatment: the container can still detect DOM focus moving into it (for example an iframe becoming `document.activeElement`) and show the engaged style, without knowing which keys.
- **Engaged means on screen.** "It usually doesn't make sense to have the interactive scrolled offscreen at all when the keyboard is focused": engaging scrolls the figure into view; scrolling it away disengages.
- **Engaging:** press, tap or Tab. A figure that is the whole page (an exhibit's live game, fullscreen) is engaged from load.
- **All keys** (a typing tutor): engaged only by an explicit press, a stronger state ("Typing — Esc to leave"), Esc always disengages, Cmd/Ctrl shortcuts stay with the browser.

Open: whether a canvas-loop sketch sees undeclared keys at all (lean: no). Existing sketches that read keys (the music box, the planets example) would need a declaration.

Related: `issues/features/2026-11-24-box-fullscreen-container.md` (another thing the container does for any child). An uncommitted canvas-loop change in worktree-canvas-brushes blocks all scroll keys while the canvas has focus; under this design it would block only declared keys while engaged.
