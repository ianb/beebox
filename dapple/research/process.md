# Drawing with references and reviewing results

Study names and paths marked local refer to an optional experiments
workspace. Use the test descriptions to build new examples in a fresh
checkout. The [measurement log](../EXPERIMENTS.md) records the results.


[Queue](README.md) · Arthur sources (local arthur/) ·
[Review proposals](../history/2026-12-17-illustration/2026-12-17-tufte.md)

**Goal.** Find which parts of an image can enter an editable animation
directly and which artistic decisions need to be made again. Give the
next agent a way to check the result in motion.

## R1

**Ready · Generated poses as corrections.** The tea studies (local tea-study/mouse.html)
varied generator use and drawing method together. Arthur’s pencil and
print studies also changed the acting instructions. The programmable
version (local arthur/arthur.js) shows that reconstruction is
possible. Which parts of a generated drawing are worth transferring?

- Pick one difficult sleeve bend with an established design and pose
  guide. Freeze wrist, shoulder, cuff, palette and camera. Use the same
  guide for every request. Save the inputs and count rejected attempts.
- A draws the sleeve from code alone. B uses one reference for an authored
  outline. C fits labeled regions from that reference to the arm.
  D uses several guided bends to store contour differences relative to
  the joint, then interpolates them. Keep a bend and a reverse turn
  unseen during fitting. Record any correction that needs a view swap.
- Show the same loop with labels hidden. Compare silhouette, grip,
  sleeve identity and popping on the unseen poses. Move the wrist after
  fitting to test editability. Track repair time separately from visual
  preference. If B works equally well, retain the reference workflow.
  If D generalizes, repeat at a knee before building a corrective system.

## R2

**Waiting for a suitable cleared drawing · Paper to motion.** Follow
[the local hand-drawn workflow](../for-agents/hand-drawn-animation.md)
using only the Dapple checkout. Choose a drawing with a pale feature,
a closed hole and an overlapping limb. Compare plain extraction, a
registered part map and a generated replacement for the hidden part.
Show on light and dark backgrounds, then move the joint through a turn.
Keep the simplest method that preserves the original marks and fills
the revealed gap. Repeat from Codapple before changing either agent’s
instructions. Record which step still needs another tool.

## R3

**Ready · Can we find the revealing moment?** In the rail comparison (local wick-lane/inspect.mjs)
all three reviewers spotted the missing palm. Only the one with distances
identified the peak drift. The invisible hand still measured zero.
This trial used one reviewer per view and a probe specific to the stairs.
Keep ordinary viewing as the baseline.

On a second contact, such as Arthur’s hammer (local wick-lane/chores-tea.ts),
compare six evenly spaced crops to six chosen around the greatest measured
misses during intended contact. Include a clean run, a one-frame miss
and an occlusion fault. Hide the fault schedule. Record faults noticed,
false alarms and whether the proposed fix is appropriate. Replay the
whole action before deciding. Only consider a shared selector if it
finds consequential misses at the same review budget.

## R4

**Waiting for a second useful strip from R3 · Codapple feedback.**
Try a temporary reply to a mark on the grip. Preserve the source part,
tick, scale and crop transform. Show one strip aligned to the floor and
one to the prop. Map a second mark from the strip back to the full frame
and check the same part is selected after mirroring. A fixed crop is the
control. If the strip does not change the diagnosis or shorten review,
leave it as an ad hoc reply.

## R5

**Ready · Screen print at scene scale.** Compare Wick Lane (local wick-lane/figure.ts)
with flat fills, light print and [full print](../docs/print-styles.md#presets).
Keep the shapes, stock and palette identical. Check a moving eye, hand,
tree fork and small appliance at house scale, then in close-up. Ask which
details flicker and whether the set and actor feel drawn together. If
the flat version already fails, change the shapes before the shader.
Reserve a new preset for an effect the current pair cannot express.
