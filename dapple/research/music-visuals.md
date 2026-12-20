# Timing pictures to music

**Working recommendation.** Keep music analysis outside the renderer. For a recording, prepare a small score in seconds. Use the audio playback position to sample it. For a stream, expose measurements with their observation times and an optional predicted pulse. Give the artist control over which events deserve a change of scene.

The optional local workshop study **Hearing the turn** compares the approaches. Its audio credits and rebuild instructions live in the signal directory. The public [Backlots figure](../gallery/backlots/figure.ts) remains a simpler example. Its [analysis script](../gallery/backlots/analyze.py) filters below 105 Hz and above 5,500 Hz, computes 10 ms RMS levels and stores four readings together at 25 Hz. It assumes a known tempo. Its color entries are editorial decisions.

## Which musical question?

| Question | Evidence to collect | Candidate action |
| --- | --- | --- |
| What struck just now? | Positive changes in spectrum across bands, called spectral flux. Compare against a moving background. | A spark with a quick attack and a longer decay. A bright transient alone cannot distinguish a shaker from a hat. |
| What pulse continues between attacks? | Repeated spacing in an onset envelope, then phase within the period. Compare half and double tempo. | Put evenly timed lights along a moving route. Keep the camera steady. |
| Which beat begins a bar? | Estimate downbeats from context and inspect their spacing. | Arrange a gesture so it resolves on the first beat. |
| What changed around here? | Compare several seconds on each side in bass, midrange, treble and pitch content. | Offer an audition region. The biggest contrast can sit inside a transition. |
| What arrived or left? | Measure the direction and persistence of a change on each side of candidate downbeats. | Give an entrance and an exit separate treatments. |
| Have we been here before? | Compare sequences of spectral bands and chroma, which folds pitches into twelve classes across octaves. | Bring back a motif or place. Change one detail on the return. |

## What to listen for

1. In *Memorize*, try Garage in and Garage out. Compare change peaks, snapping to bars, then sustained bass returns and exits. Broad changes at 64.75 and 97.25 s snap to 64.08 and 98.04. Testing bass direction places them at 64.08 and 96.06. A two-second difference matters when steering through a door.
2. Compare 128.06 and 160.06 s with 176.06. The bass comes back each time. The highest band weakens at the first two and brightens at the third. Listen for what remains exposed. Try removing detail when the highs vanish, even as the bass grows.
3. In *Dancefloor*, compare 16.30 and 91.30 s. These entries have nearly equal bass and high-band changes. The strongest independent eight-second match begins at 19 and 94 s. Both point to a 75-second separation, or 40 four-beat bars at 128 BPM.
4. In the Fulda performance of Beethoven's Fifth, compare 4 and 90.5 s, then 64 and 150.5. Matching passages persist despite weak evidence for one fixed tempo. Use gestures or local events. The model's beat intervals vary from about 0.30 to 0.66 s between the 10th and 90th percentiles. Changes in metrical level can contribute to that range.

## Offline procedure

- Preserve the recording's time origin. Decode mono at 24 kHz for analysis. This study uses a 2,048-sample Hann window every 10 ms. Pool seven bands and approximate chroma into quarter seconds for structure. Retain finer timestamps for beats. Bass levels are normalized separately per recording, so equal values across songs need not be equally loud.
- Estimate a steady grid by testing which frequencies from 1 to 3.2 Hz recur in bass attacks and overall spectral flux. Prefer a timeline of individual beats and downbeats for flexible music. The study also runs [Beat This!](https://github.com/CPJKU/beat_this), final0 with minimal postprocessing. Its downbeats are proposals. A count of predicted bar starts does not establish the meter.
- Find contrast peaks using the distance between adjacent feature averages with four and eight seconds on each side. This is a compact relative of [Foote's checkerboard novelty method](https://www.audiolabs-erlangen.de/resources/MIR/FMP/C4/C4S4_NoveltySegmentation.html). Detect repeated material independently using matched windows at least twelve seconds apart. See [recurrence matrices](https://librosa.org/doc/main/api/generated/librosa.segment.recurrence_matrix.html). Fixed windows can miss tempo changes and transposed returns.
- On steady dance music, test a four-beat bar at each predicted downbeat. Require both following bars to exceed the preceding bar by at least 15 normalized bass points. For an exit require both following bars to sit at least 15 points below both preceding bars. Suppress neighboring duplicates. This heuristic is tuned on two tracks. A drop also has context such as preceding tension and release. See [Yadati et al.](https://archives.ismir.net/ismir2014/paper/000297.pdf).
- Let someone audition six seconds on each side. Save the raw time, proposed anchor, evidence, and chosen time independently. A visual cue should specify preparation, arrival, hold and release. For a turn, work backward from arrival along the road. For a repeated refrain, reuse a visual motif with a different finish. Seek to the middle of each animation and check that the state reconstructs.

## Real time

The test feeds [AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/process) blocks into a rolling listener. Only downmixing and packet collection run on the audio thread. It sends 10 ms packets to the page. The listener uses low-pass energy, overall energy and a high-frequency residual. It estimates period from autocorrelation every quarter second over four to eight seconds, then estimates phase from attacks. It compares the last second with the four preceding seconds for change alerts. These are different measurements from the offline spectrum.

| Recording | Fixed grid estimate | Live pulse available | Within 3 BPM when available | Median and 90th percentile disagreement with model |
| --- | --- | --- | --- | --- |
| Memorize | 120.00 | 66.5% | 96.9% | 62 / 126 ms |
| Dancefloor | 127.99 | 82.8% | 96.6% | 37 / 47 ms |
| Beethoven V, I | Rejected | 2.7% | No reference | No comparison |

These are full-file causal replays at 100 ms reporting intervals. The final column compares the forecast next pulse to the nearest offline model beat only when estimated tempo is within 3 BPM of the listed value. It measures agreement, not perceptual accuracy or device latency. The browser test uses the same listener on playing recordings. No microphone or physical output delay was tested.

Use immediate measurements for texture. When phase is stable, forecast the next pulse and prepare a small gesture. When confidence falls, let existing motion finish. A live change alert may refer to a build or a dropout before a later impact. Avoid making an irreversible scene cut from that alone. If the source can be delayed, a lookahead buffer buys preparation time at the expense of interaction latency. For playback calibration compare the [audio output timestamp](https://webaudio.github.io/web-audio-api/#dom-audiocontext-getoutputtimestamp) with display time, then check against actual speakers and screen.

## Next comparisons

- **MV1 · test on unseen dance tracks.** Ask listeners to mark builds, returns and exits before seeing detections. Count misses and false suggestions separately. Compare the simple rules with [All-In-One](https://github.com/mir-aidj/all-in-one) for structural sections. Its label vocabulary may miss dance-specific gestures.
- **MV2 · test live anticipation.** Compare the rolling listener with [BeatNet](https://github.com/mjhydri/BeatNet) on the same stream. Record coverage, prediction lead, phase drift and recovery after a silent break. Include a live instrument and a tempo ramp.
- **MV3 · separate instruments.** Compare full mix and isolated percussion, bass and melodic stems on ambiguous passages. Keep stems only where the visual cue becomes more specific. The current study does not identify instruments.

The alternative models in this section were reviewed as options. Only Beat This! ran in this study.
