// Deliberately small baseline for separated claps or table taps in a quiet room.
// A timestamp marks a rise in energy, not a beat or a proposed score position.
import { spawnSync } from "node:child_process"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import type { Rhythm } from "./song.ts"

const rate = 24000
const hop = 120 // 5 ms
interface Tap { seconds: number, strength: number }

export function detect(samples: Float32Array): Tap[] {
  const rises: number[] = []
  let previous = 0
  let peak = 0
  for (let i = 0; i < samples.length; i += hop) {
    let sum = 0
    const end = Math.min(i + hop, samples.length)
    for (let j = i; j < end; j++) sum += samples[j]! ** 2
    const energy = Math.sqrt(sum / hop)
    const rise = Math.max(0, energy - previous)
    rises.push(rise)
    peak = Math.max(peak, rise)
    previous = energy
  }
  // One local maximum per short burst. Normalized strength is relative to this take.
  const threshold = Math.max(0.004, peak * 0.12)
  const taps: Tap[] = []
  for (let i = 0; i < rises.length; i++) {
    const value = rises[i]!
    if (value < threshold || value <= (rises[i - 1] ?? 0) || value < (rises[i + 1] ?? 0)) continue
    const next = { seconds: i * hop / rate, strength: value / peak }
    const last = taps.at(-1)
    if (last && next.seconds - last.seconds < 0.045) {
      if (next.strength > last.strength) taps[taps.length - 1] = next
    } else taps.push(next)
  }
  return taps
}

// Explicit one-to-one tracing only. An extra or missing hit needs a listening decision.
export function trace(taps: Tap[], guide: {
  beatZeroSeconds: number, bpm: number, positions: number[], beats: number, take: string
}): Rhythm {
  if (taps.length !== guide.positions.length) throw new RangeError("Review unmatched taps")
  if (!Number.isFinite(guide.bpm) || guide.bpm <= 0) throw new RangeError("Invalid tempo")
  return {
    beats: guide.beats,
    hits: taps.map(({ seconds, strength }, i) => {
      const beat = guide.positions[i]!
      const offsetSeconds = seconds - guide.beatZeroSeconds - beat * 60 / guide.bpm
      return { beat, offsetSeconds, strength, source: guide.take + "/" + i }
    }),
  }
}

export function readAudio(path: string): Float32Array {
  // A local file only. Decode at most a minute. Do not write over the input.
  const result = spawnSync("ffmpeg", [
    "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", resolve(path),
    "-t", "60", "-vn", "-ac", "1", "-ar", String(rate), "-f", "f32le", "pipe:1",
  ], { maxBuffer: 8 * 1024 * 1024 })
  if (result.error) throw result.error
  if (result.status !== 0 || !result.stdout.length) throw new Error(result.stderr.toString() || "No audio")
  return new Float32Array(Uint8Array.from(result.stdout).buffer)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2]
  if (!path) throw new Error("Pass a path to a local recording of taps")
  const samples = readAudio(path)
  console.log(JSON.stringify({ analyzedSeconds: samples.length / rate, taps: detect(samples) }, null, 2))
}
