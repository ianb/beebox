# Small, expressive drawings

Study names and paths marked local refer to an optional experiments
workspace. Use the test descriptions to build new examples in a fresh
checkout. The [measurement log](../EXPERIMENTS.md) records the results.


[Queue](README.md) · [Original comparisons](../history/2026-12-17-illustration/2026-12-17-pixels.md)

**Goal.** Preserve identity, action and physical contact at the final
pixel size. Find where an artist needs to choose the pixels explicitly.

## P1

**Ready · Teapot at 24 pixels.** The first four workflows changed the
design and the pose along with the amount of generation. The later size
comparison included a repair to pale petals. Neither isolates sampling.

- Open the pot (local tea-study/teapot.html) and inspect
  the source strip (local tea-study/tip.png),
  builder (local tea-study/build.cjs) and
  redraw (local tea-study/redraw.cjs). Use one crop per pose,
  one palette, identical registration and the same cleanup for all rows.
  Start with the tilt. Freeze the handle, lid and spout landmarks before
  choosing a method.
- A uses the existing color vote. B labels connected regions first and
  reserves the handle opening and spout tip. C draws clusters by hand
  from those landmarks. Record per-pose exceptions for all three.
- Continue through level, tilt and pour. Replay the existing sequence (local tea-study/sheet.js)
  at its original holds. Deliver a shuffled three-row sheet and loop at
  1× plus an integer enlargement. Ask where a finger would go and where
  the stream would start. Check which frames close the hole or make the
  lid jump. Count manual repairs alongside visible failures.
- If A reads equally well, keep it. If B matches C with fewer repairs,
  repeat on the mouse (local tea-study/mouse.html) at 48 pixels
  before generalizing. If only C works, document the redraw choices.
  If all fail, repeat at 48 with the same crops. Report whether size
  alone changed the result. Carry a legible pot into [D1](depth.md#d1).

## P2

**Ready · Pixel movement.** [Union Yard](../gallery/union-yard/README.md)
separated stable truck edges from smooth travel. Moving a stamp preserved
wheel detail but rounding held several updates on the same pixel.

Replay a slow diagonal followed by a fast reversal using the same stamp.
Compare integer placement, fractional layer translation and edge coverage.
Lock the camera, then repeat with a moving camera. Show a real-time loop
and a wheel-aligned strip. Record repeated positions separately from
changes inside the wheel. Prefer the simplest placement that preserves
the silhouette without a visible beat. Frame differences alone cannot
establish smooth browser playback.

## P3

**Ready · What should a tiny character inherit from a mesh?**
Headland (local headland/README.md) and
Breakwater (local breakwater/README.md) give us projected
material IDs and baked sprites. Profile boots can merge.

Use the same three landing poses and a side-to-rear turn. Compare direct
material fills, cleanup of isolated pixels and explicit redraws of the
shoe gap, cuff and face. Keep the body size, palette and contact foot
fixed. Check facing direction, leading leg and whether an eye flashes
for one frame. Retain a cleanup rule only if it survives a second action
without erasing a deliberate single pixel. Feed face failures to [D5](depth.md#d5).

## P4

**Waiting for a contact sequence from D1 · Timing versus resolution.**
Replay one approved reach on two grids, first at identical exposure times
and then holding selected drawings while the prop travels continuously.
Show both equal display widths and equal magnification per pixel. Identify
the first slipping grip or crawling edge. If longer holds help the face
and harm the grip, try separate exposure schedules for the face and arm
before adding more poses.
