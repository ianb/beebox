[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Sound: voices and instruments
<!-- Produced from dapple/facts/sound-voices.yaml at threshold topic; edit the base, not this file. -->

This file covers an optional `sound(model, p)` export returning voices; `note` voices on `marimba`, `bell`, `kalimba`, `epiano`, `pad`; `u.scaleNote(step, { root, scale })`; `pluck`, `tone`, `noise`.

## The sound export

An optional `sound(model, p)` export returns the sounds the model holds, as
voices. Both runtimes ask after `init` and after each batch of inputs and
any due tick. An untimed action is a batch of its own. A queued voice starts
even while the model sleeps, without sending it a tick.

For a press, increment `n` in `update`. Return
`n ? [{ id: String(n), at: "now", kind: "sample", name: "ding" }] : []`
from `sound`. A new id plays once. Untimed headless runs put the first input
at zero and space inputs by `--input-ms` (default 1000 milliseconds) for
audio only. Untimed and until-rest runs include the sound's tail. A fixed
duration cuts off at the end of the run.

```ts
export function sound(model: DeepReadonly<Model>): readonly Voice[] {
  return model.hits.map((h) => ({ id: `hit-${h.n}`, at: h.tick, kind: "sample", name: "ding", variant: h.n }));
}
```

## Choosing sounds

You cannot hear the result, so choose by meaning. Use a recorded sound from
the library for an event, and an instrument note for anything musical or
anything that shows a value by pitch. Use `tone`, `noise` and `pluck` only
when nothing below fits.

| The figure… | Use |
|---|---|
| confirms a right answer, a match, a reward | `sample` `ding`, `confirm`, or `chime` |
| rejects a move or an answer | `sample` `error` (once; never repeat it rapidly) |
| responds to a press, a toggle, a selection | `sample` `click`, `toggle`, `select`, `tick` |
| shows objects landing, touching, dropping | `sample` `knock`, `thud`, `clink`, `metal`, `drop` |
| shows a value rising or a count growing | `note` with `u.scaleNote(count)` on `marimba` or `kalimba` |
| finishes a level or a whole task | `sample` `fanfare` or `steel-drum`, or a three-note `bell` or `epiano` run |
| needs a soft background chord | `note` on `pad`, with `duration`, at gain 0.1–0.2 |

Rules that keep a figure pleasant:

- Make a sound for an event the learner caused or should notice. Never make a
  sound every tick or on every hover.
- Keep gains low: 0.3–0.5 for one sound, 0.15–0.25 each when sounds overlap.
  Voices add up and clip at ±1.
- Space repeated sounds at least 4–6 ticks apart, and vary `variant` (and a
  small `rate` change, 0.9–1.1) so a repeated sound does not sound mechanical.
- Use notes from one scale. `u.scaleNote(step)` gives the pentatonic scale on
  C4, where any notes sound well together.
- Prefer short sounds. Silence is fine: a figure with no sound is better than
  one with a harsh sound.

## Voice kinds

Use `at: "now"` to start a voice when first returned. Untimed figures
require it. Timed figures can also set `at` to an absolute tick, no
earlier than the tick that first returns the voice. Give each voice an
`id` and an optional `gain` from 0 to 1 (default 0.5).
Use 20–20,000 Hz for `freq` and more than 0 through 10 seconds for
`duration` and `decay`. Sample `variant` must be a nonnegative integer.

- `sample`: a recorded sound. `name` (in [sound-samples.md](sound-samples.md)), `variant` (which take, default 0;
  wraps around), `rate` 0.5–2 (playback speed: faster is higher and shorter).
- `note`: an instrument note. `instrument` (below), `note` (a name: a letter,
  an optional `#` or `b`, and an octave, as `"C4"`, `"F#5"`, `"Bb3"`;
  C0–C9), `duration` seconds (optional; a struck instrument rings at most this
  long; the `pad` holds this long, then fades over 0.4 s). Notes are scaled so
  their loudest sample is `gain`.
- `pluck` (`freq`, `decay` seconds, `brightness` 0..1), `tone` (`freq`,
  `duration`, `wave` sine/triangle/square), `noise` (`duration`): raw
  primitives. A `square` tone is harsh; avoid it.
- `noise` takes `color` (`white`, the default, hisses; `pink` rustles like
  leaves; `brown` rumbles like wind) and `attack` (seconds to swell in, less
  than `duration`; it then falls away over the rest). Without `attack` it starts
  loud and dies away fast, a click or a swish. A gust of wind:
  ``{ id: `gust-${n}`, at, kind: "noise", color: "brown", duration: 4, attack: 1.5, gain: 0.2 }``.

`u.scaleNote(step, { root, scale })` returns a note name `step` scale steps
from `root` (default `"C4"`; negative steps go down). `scale` is `pentatonic`
(default), `major` or `minor`. A result outside C0–C9 is an error, so keep
the step in range (`count % 10` stays within two octaves). Call it in
`update` and keep the note in the model.

## Instruments

| Instrument | Sound | Default length |
|---|---|---|
| `marimba` | wooden bars, warm and short | 1.2 s |
| `bell` | a church-like bell, long ring | 3 s |
| `kalimba` | thumb-piano tines, a bright pluck | 1.5 s |
| `epiano` | electric piano, soft and round | 1.5 s |
| `pad` | a sustained, soft synth tone | `duration` (1.5 s) |

## Recorded soundtracks

For a recorded song that drives an animation, use `accepts.time` of
`"always"` and declare `presentation.soundtrack` in the manifest.
Give it a `src` naming an MP3, WAV, M4A or Ogg file directly inside
`assets/` and a `title`. Optional fields are `artist`, `credit` and
`loop`. The browser's `mountFigure` and `dapple page` follow the
recording with the regular tick messages. Headless runs reproduce
the visuals and omit the soundtrack audio.
