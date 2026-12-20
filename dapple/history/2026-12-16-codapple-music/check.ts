import assert from "node:assert/strict"
import { detect, trace } from "./read-taps.ts"
import { schedule, sequence, song, verse } from "./song.ts"

const events = schedule(song, 120)
assert.equal(song.beats, 16)
assert.equal(new Set(events.map(n => n.id)).size, 40)
const ab = events.find(n => n.pitch === 68)!
assert.deepEqual(ab.groups, ["return", "top"])
assert.equal(ab.beat, 12)
assert.equal(ab.start, 6.18)
assert.deepEqual(ab.origins, ["pulse/2", "top/2", "sweep/top"])
assert.equal(events.filter(n => n.origins.includes("pulse/2")).length, 10)
assert.equal(events.find(n => n.beat === 4 && n.part === "top")!.pitch, 69)
assert.throws(() => sequence([{ id: "a", music: verse() }, { id: "a", music: verse() }]))

const signal = new Float32Array(24000 * 4)
assert.deepEqual(detect(signal), [])
const positions = [0.25, 1.22, 2.28, 3.24]
for (const t of positions) {
  const start = Math.round(24000 * t)
  for (let i = 0; i < 1200; i++) signal[start + i] = Math.exp(-i / 200) * Math.cos(i * 0.4)
}
const taps = detect(signal)
assert.deepEqual(taps.map(t => t.seconds), positions)
const guide = { beatZeroSeconds: 0.25, bpm: 120, positions: [0, 2, 4, 6], beats: 8, take: "take-1" }
assert.throws(() => trace(taps.slice(1), guide))
const traced = schedule(verse({ rhythm: trace(taps, guide) }), 120)
assert.equal(traced.filter(n => n.source === "take-1/2").length, 5)
for (const [i, time] of positions.entries()) {
  assert.ok(Math.abs(traced[i * 5]!.start + guide.beatZeroSeconds - time) < 1e-8)
}
console.log("Song, reverse lookup, timing and synthetic tap checks passed.")
