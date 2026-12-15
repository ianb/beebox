# The vocabulary, tested again with the names as built (14 December 2026)

*A dated record. The owner asked, once everything had landed: "Redo the
tests with the new names." Run by Claude against main at `a27bfd5`.
Questions are in `probes/`, every raw answer in `answers/`.*

Fresh agents (Claude Haiku and Sonnet through `claude -p`, no tools, an
empty directory) were given five lines about the library, with no phrase
that names a kind of thing ("gallery", "sketch") and with opaque ids. One
model family; small numbers.

## What holds

| Test | Result |
|---|---|
| Write a figure from docs/start.md alone, type-checked (p4): a draggable dot; a square that pulses for 20 ticks on a press and must get no time while still | 32 of 32 pass the figure type check. All 16 dots declare `pointer: ["drag"]` and no time; all 16 pulses declare `time: "request"`, `pointer: ["down"]` and export `wake`. |
| `{ at: 120 }` from `wake`, at tick 100 | 10 of 10: tick 120 ("`at` names a point in time") |
| `cullBox`: can draw outside / used for clicks / skipped off screen | right on all three, 10 of 10 |
| `symbol` and `use` | named unprompted 24 of 24 and 20 of 24; understood 10 of 10 |
| `tick` | named unprompted 24 of 24; understood as a simulation step |
| `mount` | understood 10 of 10 (unprompted: instance 21, mount 3) |
| `size`, `clock: "hour"`, `summary`, moments and `preview`, `time: "request"` with `wake` | understood by all |
| Pointer words for five scenarios (p3) | hover 24 of 24, down 24, drag 23, click 24 |
| What each pointer word delivers (p1) | `down`, `drag`, `hover`, `click` read correctly |

## What does not

**`hold` is read as `drag`.** Asked what `pointer: ["hold"]` delivers, 12
of 12 said press, movement while pressed and release; it delivers press
and release. For "charges while pressed, fires on release", half declared
`click` as well as `hold`. Alternatives (p1b): `["down", "up"]` was read
correctly by 12 of 12, as was `["press", "release"]`.

**`inputs = {}` is misread by half.** Asked whether a click, a key press
or time can change a figure with `export const inputs = {}`: Sonnet 6 of 6
said no (right); Haiku 5 of 6 said yes to all three, reading `inputs` as
the settings and the events as arriving regardless. This is the guarantee
the declaration exists to give. With the same question and another name:
`accepts` 10 of 12 right, `listens` 9, `receives` 7, `subscriptions` 6,
`inputs` 6. With a non-empty declaration every name was read correctly.
Asked to name the declaration unprompted, agents said `subscriptions` 16,
`inputs` 7.

**`--ticks 41`**: Sonnet says 0 to 40; Haiku says 1 to 41. The docs state
it; nothing in the flag does.

**A button's value**: agents expect `params.reset` to be true for one
update; it has no value and sends a `button` message. A docs matter.

**Unprompted names that differ from ours** (comprehension of ours is
fine): the work is "sketch" (14 of 24; "piece" 6, without the leading
phrase of the first round); the inputs file is "script" (17); the facts
file is "manifest" (11) or "meta.json" (9); moments have no common name.

## Claude's recommendations (not decided)

1. `hold` becomes `"up"` beside `"down"`: `pointer: ["down", "up"]`.
2. The export `inputs` becomes `accepts`, keeping "inputs" as the word in
   prose and for the inputs file. The owner's principle is stated in terms
   of inputs, so this one is the owner's to decide.
3. `--ticks` stays; the transcript's header already says which ticks ran.
