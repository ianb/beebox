# Instruments, samples and musical languages

December 16, 2026 · Agent research. [Playback and transcription](2026-12-16-research.md) · [Design](2026-12-16-design.md)

## A palette for the first listening session

Start with three contrasting sounds. A piano exposes the timing inside a chord. A short dry knock makes the position of a hit obvious. A sustained voice exposes continuity, the shape of a release and whether a change crosses a loop boundary gracefully. Dapple already supplies versions of all three. I would spend the first external sample budget on an instrument where a harder or softer touch changes the *character* of the sound.

These are candidates from published documentation. Nothing external was downloaded into the work. License labels are the ones reported by the sources. Check the exact assets, mappings and distribution terms before bundling or publishing.

| Resource | What I'd use it for | Practical qualification |
| --- | --- | --- |
| [Dapple synthesis](../../src/core/sound/instruments.ts) and [Kenney effects already here](../../src/core/sound/library/catalog.ts) | A repeatable baseline, the five-string sweep, rhythm fixtures and short percussion | The catalog identifies the recordings as CC0. The current synth normalizes each note to a target peak. Raising gain alone doesn't make a pianist strike a key differently. |
| [Versilian Community Sample Library](https://github.com/sgossner/VCSL) | Small sets of individual acoustic sounds. Start with something unconventional such as [wine glasses](https://github.com/sgossner/VCSL/tree/master/Idiophones), then build a custom playable surface | The project describes a CC0 collection. Pick a few samples and author a mapping. Listen for abrupt changes at recording boundaries. |
| [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Try a string, a wind instrument and a percussion sound in the same phrase. Explore whether the composition can pass a gesture between instruments | CC0 per repository. Choose by available articulation, pitch coverage and attacks. A long bow onset and a mallet hit may need different preparation to arrive together. |
| [Salamander Grand Piano v3](https://github.com/sfzinstruments/SalamanderGrandPiano) | A focused test of a sweep with real differences in touch. Sixteen velocity layers, plus release and resonance material | This particular SFZ reconstruction describes CC BY 3.0 and relies on SFZ 2 and ARIA extensions. Audition against a compatible player. A hand-picked subset is a new mapping with limitations. |
| [AVL Drumkits](https://github.com/studiorack/avl-drumkits) | Black Pearl or Red Zeppelin for comparing light and heavy hits. The linked collection describes five velocity layers per kit piece | Read [Glen MacArthur's sample license](https://bandshed.net/pdf/AVL-Drumkits%20CC-BY-SA%20License.pdf) before redistributing samples or a derived kit. Keep this separate from an initial CC0 bundle. |
| A personal kit | Record finger taps, a mug, a desk, a loose string or the particular *tss* the person just made. Let them play it immediately | Keep the raw recording, chosen boundaries, gain, tuning, permission to reuse and a preview. Treat a private vocal take differently from a distributable sample pack. |

### What makes a sampled instrument playable?

A sample is a recording. A sampler needs rules for which recording to use, when to start it, and how to leave it. The [SFZ drum tutorial](https://sfzformat.com/tutorials/drum_basics/) and [opcode reference](https://sfzformat.com/opcodes/) provide a useful checklist. SFZ is a text format for mapping recordings to performance controls. We can learn from it without committing to implementing the format.

- **Regions and root pitch.** A recording covers a range of keys and strengths. Choose an appropriate source before pitch shifting. A pitch shift made by playing a sample faster also shortens it. Use closely spaced recordings if that becomes objectionable.
- **Velocity layers.** Striking a drum harder may bring out entirely different resonances. Pick or blend a different recording. A gain curve can refine that choice.
- **Repeated attacks.** A round robin rotates among takes. Anchor the choice to the occurrence or persist the selected sample, so a skipped passage in a demonstration doesn't accidentally change the next hit. Freeze choices for a fair A/B.
- **Contact and release.** A short strike, a key held under a sustain pedal and a bowed note need different endings. Preserve release events. A closed hi-hat cuts a ringing open one. A re-strike can excite an already ringing body.
- **Onset and latency.** Mark where the attack is perceived inside the file. Scheduled playback can start a slow attack early. Live playing can't predict an unannounced gesture. Choose a responsive articulation for the direct instrument and let the person compare it with the rendered one.
- **Space and dynamics.** Keep dry options. A shared room can help sounds cohere. A long reverb can obscure the timing someone is trying to demonstrate. Give the producer a way to hear the direct sound.

For an initial implementation I'd use a small manifest with a sample digest, URL or local asset reference, license record, decoder requirements, source pitch, key and velocity ranges, articulation, variant, attack offset, optional sustain loop and release policy. Preload the upcoming working set. A 10-second stereo 48 kHz buffer decoded to 32-bit floats takes 3.84 MB before overhead. A hundred of these take about 384 MB even if the downloads were small. Decode outside the performance path and show when a comparison is ready.

[smplr](https://github.com/danigb/smplr) is worth a short integration test for a web piano and drums. Its examples cover playing scheduled instruments and offline rendering. [SpessaSynth](https://github.com/spessasus/spessasynth_lib) is another candidate when a SoundFont or DLS bank is the asset we have. Check the library license separately from each bank's rights, and identify external fetches before assuming offline operation. I'd use a dedicated backend for a large existing format and stay with direct Web Audio for the tiny hand-authored kit.

### A concrete listening test

Use the same notes, gain staging and phrase three times. First vary only the spacing of the strikes. Then restore the original spacing and vary only the velocity layers. Finally let one continuous hand motion control both, with a player-selected peak and a deliberately missed string. Compare the third chord in isolation and in the full phrase. The question for the player is which version conveys their motion and whether they can repeat or revise it deliberately. A waveform can verify starts and clipping. It cannot answer that question.

## Libraries to borrow ideas from

### Strudel and Tidal

The most useful feature is their treatment of time. In [Strudel's own example](https://strudel.cc/technical-manual/patterns/) a sequence with two top-level elements, the second a pair, divides a cycle into a half and two quarters. In ordinary pseudocode the query is

```ts
const pattern = sequence("low", ["middle", "high"])
const hits = pattern.queryArc(0, 1)
```

| Span in cycles | Value |
| --- | --- |
| 0 to 1/2 | low |
| 1/2 to 3/4 | middle |
| 3/4 to 1 | high |

A cycle is a unit of pattern time. The composition chooses its relation to bars or seconds. A transformation may change the interval it asks its input for, transform the returned events, or both. To run a phrase twice as fast, query twice as much source time and scale the results back. [Conditional modifiers](https://strudel.cc/learn/conditional-modifiers/) can transform every fourth cycle. [Tidal's time reference](https://tidalcycles.org/docs/reference/time/) offers more examples.

There is a real design choice in combining a rhythm with a pattern of changing chords. Does each attack sample the harmony at its start? If a chord changes during a long note, should the note continue, slide, or split? A relative time function alone doesn't answer that. Offer explicit combinations. Start with *sample at attack* and *split on harmony change*. In the finite song, keep a chord reference alongside the resolved pitch so the agent can explain the choice. A small pattern library can be useful even if the rest of the piece is handwritten.

### SCAMP

[SCAMP's Python Session](https://scamp.marcevanstein.com/scamp/scamp.session.Session.html) combines a clock, an ensemble and a transcriber. It can record what the session plays into a Performance. This is an excellent model for capturing a concrete result from an imperative musical process. Its transcription here means observing performed events that the program knows about. Reading an unknown microphone recording is a separate problem. Compare the original events with a [quantized interpretation](https://scamp.marcevanstein.com/examples/tutorial_09_simplified_quantization.html) for notation. Keep both.

### SuperCollider

[SuperCollider](https://supercollider.github.io/) separates its language client from its synthesis server. The native language is sclang. The useful precedent is that intricate programming and sound generation have different deadlines. A composition edit, agent response or analysis failure shouldn't take down the sound engine. Web Audio gives us much of that separation at the beginning.

### Tonal and music21

[Tonal](https://github.com/tonaljs/tonal) supplies TypeScript building blocks for notes, intervals, scales, chords, voicings and progressions. I'd try it first for a small Western tonal vocabulary. [music21's Roman numeral guide](https://music21.org/music21docs/usersGuide/usersGuide_23_romanNumerals.html) shows a richer bidirectional example. Given a key and a harmonic function, produce pitches. Given a chord and context, propose a function. Keep the explanation beside an audible comparison. Ambiguous analyses can coexist.

In the [electric piano example](three-passes.mp3), the third harmony changes from F–A–C to F–A-flat–C. In C major this can be understood as borrowing the minor iv chord from C minor. On the top line we hear the intended pitches G–A–A-flat–G. The same change can be authored as a chord progression, a downward movement of a particular voice, or a special event in the return. These explanations suggest different edits if the key, melody or instrumentation later changes.

Theory modules can propose constraints or materials while the composition retains the right to contradict them. A tuning system may return frequency ratios. A percussion module may talk about interlocking roles. A bowed instrument can start with pressure and a continuous pitch trajectory. Avoid making a twelve-tone pitch class or an evenly divided bar a requirement for every module. For a tradition-specific module, involve knowledgeable musicians and cite the actual sources and performances behind it.

**My borrowing order** is the time-query idea from Strudel, a finite performance value in the spirit of SCAMP, a small Tonal adapter where helpful, and a hard boundary around real-time audio. The next library worth writing ourselves is probably the one the first player keeps needing twice.
