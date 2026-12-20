# Codapple for music

December 16, 2026 · Working notes from December 15–16, with a small executable sketch. This folder records a discussion and explores possible designs. It does not change either product. Ian's words are dated in the discussion. Recommendations and implementation choices are the agent's.

**The music keeps playing while you work on it.** You can listen from different perspectives, make marks over several passes, speak, demonstrate a rhythm or invent a way to play just the part you care about. The agent can turn an observation into a playable comparison. The producer decides what feels right.

## Start by listening

1. [Three passes, 16 seconds](three-passes.mp3). At roughly five seconds one note changes. At ten seconds the same harmony comes back with a programmed sweep. The hesitation before the top note is the kind of detail the producer might want to perform.
2. [Tracing four taps, 13 seconds](tracing.mp3). First four evenly spaced chords, then wood taps with a little bell at each detected attack, then those chords timed by the taps. The second chord comes early, the third waits, the last catches up. These are arranged hits from a recorded sample, **not a human take**. The purpose is to make it possible to replace them with one.

## Reading paths

| Question | Read |
| --- | --- |
| How did we get here? What did we change our minds about? | [Conversation record](2026-12-16-discussion.md) |
| What do functions return? How does a sound lead back to the verse, the gesture or the note that made it? | [Design proposal](2026-12-16-design.md) and [runnable score](song.ts) |
| How could it hear singing or taps? What keeps live playing, A/B comparisons, marks and MIDI in time? | [Capture, analysis and playback research](2026-12-16-research.md) |
| Which instruments and samples could we use? What is interesting about Strudel, SCAMP and music21? | [Materials and precedents](2026-12-16-materials.md) |

## My recommendation

Build the **smallest rehearsal that permits a surprise**. A finite two-phrase work, a continuous loop with a lead-in, a foreground dial, an old/new switch, a way to mark what just happened and a hand-played surface for a single chord. Let the producer demonstrate the change, talk about it, then hear it applied on the next prepared pass. Keep both performances.

The medium can be a TypeScript library. The listening, performance and conversation all live in one studio. Start in a desktop browser on localhost with Web Audio, optional Web MIDI and the existing pattern of local Codapple services. Keep a playable fallback without hardware. Add native audio only if the device and timing tests justify it. The first release can have a finite song. The longer-term ambition includes music that responds to the world.

The most useful distinction for the code is between **a position in a composition and a particular time someone heard it**. Keeping both solves several problems at once. A person can react late, an instrument can be played ahead of the beat, a revision can arrive mid-loop, and an agent can present a shortened listening tour. All still point back to the original music.

## Try a recording

Run from the Dapple root with Node 24 and the checkout's installed dependencies. FFmpeg is needed only for decoding files. No browser, microphone access, model download, network or GPU is needed. Supply a trusted local recording. The sketch reads up to the first minute. The comparison contains the input recording, so treat it as private if you use a personal take.

```sh
d=history/2026-12-16-codapple-music
node "$d/check.ts"
node "$d/read-taps.ts" "$d/four.wav"
out=$(mktemp -d)
node --import tsx "$d/audition.mjs" "$d/four.wav" "$out/comparison.wav"
printf '%s\n' "$out/comparison.wav"
```

Replace [four.wav](four.wav) with four distinct dry knocks or claps in a quiet room, roughly one second apart. Try leaning into the second chord and dragging the third. The reader prints all the candidates. The audition command needs exactly four and refuses to overwrite an existing file. It assumes a first attack at beat zero, a guide of 120 BPM and two beats per chord. These choices isolate the rhythm example. It cannot infer your meter, judge the first attack's lateness or recognize sung notes. The absolute times are retained by the reader.

- [read-taps.ts](read-taps.ts) decodes mono audio locally, measures sharp rises in short blocks and matches hits to a supplied guide. Strength is relative to the loudest rise.
- [song.ts](song.ts) uses ordinary functions to build two verses, layer five voices, apply a sweep, and inspect actual times and origins. It has no library dependencies.
- [audition.mjs](audition.mjs) uses Dapple's synth to make the three-part listening comparison. It holds attack strengths and note durations fixed so timing is the only change in the piano.
- [check.ts](check.ts) tests timing, identity, reverse selection and missing hits. The code is a discussion aid, outside the normal product builds.

## What I checked

The TypeScript files passed a separate strict check and the assertions ran under Node 24. I checked the FFmpeg decode and WAV output with the file fixture, then verified that FFmpeg could decode both MP3s. I did not judge the recordings by ear.

| Check | Observation | Limit |
| --- | --- | --- |
| Reverse lookup | The same third pulse supplies ten notes across two phrases. The top A-flat in the return starts at 6.18 seconds at 120 BPM | Explicit hand-authored IDs in a fixed example |
| Isolated wood hits | Four placements at 0.20, 1.12, 2.42 and 3.22 seconds. Recovered residuals of 0, −80, +220 and +20 ms | Same sampled knock each time, on the detector's 5 ms boundaries |
| Negative control | The simple tap reader reported 148 candidates on the 16-second electric piano example, which has 12 chords and 60 authored strikes | Short-window energy rises badly overcount sustained tones. This tool is only for separated taps. See the research for pitched input. |

The original example uses Dapple's electric piano. The wood fixture repeats [Kenney's wood impact](../../sounds/kenney/impact-sounds/impactWood_light_000.ogg) from the local CC0 catalog. The second MP3 is an encoded preview of the audition WAV. No external instrument pack was installed.

## What would change the design?

- **Playing test.** Can someone communicate a movement through five strings, then do something the designer didn't anticipate? Compare one key, pads and a continuous surface. Preserve the original take and note what changes when the instrument changes.
- **Listening test.** Try an unexpected bad note near a loop wrap and a planned tap on a later pass. Does the studio preserve both references without guessing away the difference?
- **Recording test.** Collect human taps, repeated sung syllables on one pitch, a slide, a soft entrance and a deliberately wrong note. Listen to the source, detected markers and replay. Compare missed and extra attacks, timing error and *which corrections the person actually wants*. Include silence and backing bleed.
- **Engineering test.** Verify playback with a busy UI, a late agent response, a long release across a wrap, a reconnected controller and a changed audio device. Measure on real hardware. A desktop app is worth revisiting if a browser cannot meet the actual playing requirement.
