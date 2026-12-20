// From the repository root, run with node --import tsx. No microphone access.
// Write a new WAV with (1) even piano, (2) the take with a marker per hit,
// (3) piano played with the take's timing. No automatic tempo inference.
import { writeFileSync } from "node:fs"
import { renderNote } from "../../src/core/sound/instruments.ts"
import { encodeWav } from "../../src/core/sound/synth.ts"
import { readAudio, detect, trace } from "./read-taps.ts"
import { schedule, verse } from "./song.ts"

const [input, output] = process.argv.slice(2)
if (!input || !output) throw new Error("Supply a recording of four taps and a new output WAV path")
const samples = readAudio(input)
const taps = detect(samples)
if (taps.length !== 4) throw new Error(`Found ${taps.length} hits. Listen for four separated taps in a quiet take.`)

const rate = 24000
const bpm = 120
const rhythm = trace(taps, { beatZeroSeconds: taps[0].seconds, bpm, positions: [0, 2, 4, 6], beats: 8, take: "input" })
const takeStart = 4.6
const pianoStart = takeStart + samples.length / rate + 0.6
const mix = new Float32Array(Math.ceil((pianoStart + taps[3].seconds - taps[0].seconds + 1.2) * rate))

function add(at, clip) {
  const start = Math.round(at * rate)
  for (let i = 0; i < clip.length && start + i < mix.length; i++) mix[start + i] += clip[i]
}

function piano(at, music) {
  for (const note of schedule(music, bpm)) {
    add(at + note.start, renderNote("epiano", {
      sampleRate: rate, freq: 440 * 2 ** ((note.pitch - 69) / 12),
      seconds: note.duration, gain: note.strength * (note.part === "top" ? 0.2 : 0.1),
    }))
  }
}

piano(0.1, verse({ borrow: true }))
add(takeStart, samples)
for (const tap of taps) {
  add(takeStart + tap.seconds, renderNote("bell", { sampleRate: rate, freq: 1320, gain: 0.15, seconds: 0.09 }))
}
// Keep the same attack strength so that the comparison isolates timing.
piano(pianoStart, verse({ borrow: true, rhythm: {
  ...rhythm, hits: rhythm.hits.map(hit => ({ ...hit, strength: 0.7 })),
} }))
let peak = 1
for (const x of mix) peak = Math.max(peak, Math.abs(x))
writeFileSync(output, encodeWav(mix.map(x => 0.9 * x / peak), rate), { flag: "wx" })
console.table(rhythm.hits)
