# Recorded sounds and the rules of voices
<!-- Produced from canvas-loop/facts/sound-samples.yaml at threshold topic; edit the base, not this file. -->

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
- `at` is the frame it starts on. A new voice may not start before the frame
  that first returns it, so a longer run never changes earlier audio. Events
  for frame N run before its tick, so a click can ask for a sound in the
  model and frame N's `tick` stamps it with `msg.frame`: it starts on the
  click's frame.
- At most 32 new voices a frame.
- A voice budget keeps busy moments from piling up: a new voice is dropped
  when 4 kept voices of the same sound, or 16 in all, start within 15 frames
  (a quarter second) of its start, before or after it. Each voice counts for
  that quarter second whatever its length, so a long tone repeated slowly is
  not limited. The same sound is a
  sample by name (any `variant` or `rate`), a note by instrument and note
  name, or a `pluck` or `tone` by `freq`. The budget is a safety net: a run's
  first dropped voice is a warning (a development page's too), so choose which
  hits to sound. A dropped voice stays dropped; later ones show as
  `sound dropped "hit-9" thud: …`. Both runtimes drop the same voices.
- Headless runs write `sound.wav` and `sound.png` (the waveform, a red mark at
  each voice start, a gray line each second) beside the frames, and a
  transcript line per voice (`sound sample "hit-3" ding #3`). The same voice
  renders the same samples in both runtimes.
- In a browser, sound starts after the first click, key press or control
  change on the figure; that input's own sound plays. The recorded sounds load
  separately when the figure first appears; a `sample` voice due while they
  load waits up to 0.25 s, then is dropped with a console line. Restart stops
  sounding voices.
- Replay from the start is exact. Seeking to a frame is not supported yet.
- Example: [`sound`](../src/examples/sound-tea.ts).
