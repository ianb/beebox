[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Recorded sounds and the rules of voices
<!-- Produced from dapple/facts/sound-samples.yaml at threshold topic; edit the base, not this file. -->

`sample` voices by `name` (`ding`, `click`, `open`, `knock`, about 30 more); voice `id` and `at`.

## Recorded sounds

Recordings from Kenney's audio packs (kenney.nl, CC0). "Takes" is how many
variants the name has.

| Name | Takes | Sound and use |
|---|---|---|
| `ding` | 4 | a short, clear glass ding: a correct answer, a match, a small reward |
| `chime` | 2 | a longer glassy chime that rings out: an arrival, a finished step |
| `bell` | 3 | a struck metal bell: an alarm, a timer done, a round over |
| `confirm` | 4 | a soft rising two-note confirmation: saved, accepted, done |
| `error` | 4 | a low buzzy 'no': a wrong answer, a blocked move |
| `question` | 4 | a short questioning blip: a hint, a prompt to look |
| `click` | 5 | a crisp button click: pressing a control |
| `tick` | 3 | a tiny tick, quieter than a click: a counter step, a clock, a slider notch |
| `select` | 4 | a light selection blip: picking an item |
| `toggle` | 4 | a switch flipping: turning something on or off |
| `open` | 4 | a short opening swipe: a panel or lid opening |
| `close` | 4 | a short closing swipe: a panel or lid closing |
| `rise` | 3 | an upward sweep: growing, zooming in, levelling up |
| `fall` | 3 | a downward sweep: shrinking, zooming out, going away |
| `drop` | 4 | a soft plop: dropping an item into place, a droplet |
| `pop` | 2 | a tiny pop: a bubble, a seed, something appearing |
| `knock` | 4 | a light knock on wood: a block landing, a tap on a table |
| `thud` | 4 | a soft, dull thud: something soft landing, a ball on grass |
| `clink` | 4 | a light glass clink: glassware touching, a test tube set down |
| `metal` | 4 | a light metal hit: a tool, a lid, a pipe |
| `step-grass` | 3 | a footstep on grass |
| `step-wood` | 3 | a footstep on a wooden floor |
| `step-stone` | 3 | a footstep on concrete or stone |
| `step-snow` | 3 | a footstep in snow |
| `page` | 2 | a page turning: a book, a card flipping over |
| `coins` | 2 | coins jingling: money, collecting a reward |
| `creak` | 2 | a wooden creak: a door, a branch, a floorboard |
| `chop` | 1 | a chop: an axe, a knife on a board |
| `card` | 3 | a card placed on a table |
| `dice` | 2 | dice thrown onto a table |
| `power-up` | 2 | an electronic rising arpeggio: a power-up, a level gained (game-like) |
| `zap` | 2 | an electronic zap: electricity, a laser, a spark (game-like) |
| `fanfare` | 2 | a short plucked-strings flourish: a win, a level complete |
| `steel-drum` | 1 | a short steel-drum flourish: a bright, cheerful success |

## The rules of voices

- A voice is one sound. Give each new sound a new id (keep a counter in the
  model). Returning a voice again is harmless; returning its id with
  different data is an error. Dropping it from the list does not stop it.
- `at: "now"` starts a voice when first returned. Timed figures may also
  give an absolute tick in `at`, no earlier than the position that first
  returns it. Keep the same `at` when returning the id again.
- At most 32 new voices per batch.
- A voice budget keeps busy moments from piling up: a new voice is dropped
  when 4 kept voices of the same sound, or 16 in all, start fewer than 15 ticks
  before or after it (including the same tick). The 15-tick window is
  a quarter second at 60 ticks per second. Each voice counts regardless of duration, so a long tone repeated slowly is
  not limited. The same sound is a
  sample by name (any `variant` or `rate`), a note by instrument and note
  name, or a `pluck` or `tone` by `freq`. Noise voices count as one sound across all colors. The budget is a safety net: a run's
  first dropped voice is a warning (a development page's too), so choose which
  hits to sound. A dropped voice stays dropped; later ones show as
  `sound dropped "hit-9" thud: …`. Given the same voices in the same
  order with the same start times, both runtimes make the same budget decisions.
- Headless runs write `sound.wav` and `sound.png` (the waveform, a red mark at
  each voice start, a gray line each second) beside the snapshots, and a
  transcript line per voice (`sound sample "hit-3" ding #3`). The same voice
  renders the same samples in both runtimes.
- In a browser, sound starts after the first click, key press or control
  change on the figure; that input's own sound plays. The recorded sounds load
  separately when the figure first appears; a `sample` voice due while they
  load waits up to 0.25 s, then is dropped with a console line. Restart stops
  sounding voices.
- Replaying the same score from the start requires matching the timing.
  For untimed figures the browser uses elapsed time. Recordings omit
  those intervals, so headless replay spaces inputs by `--input-ms`
  (default 1000 milliseconds). Rapid presses can drop a voice live
  that replay keeps. Seeking to a tick is not supported yet.
- Example: [`sound`](../src/examples/sound/figure.ts).
