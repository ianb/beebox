// A design sketch, independent of the Dapple API. One beat is a quarter note here.
export interface Hit {
  beat: number
  offsetSeconds: number
  strength: number
  source: string
}

export interface Rhythm {
  beats: number
  hits: readonly Hit[]
}

interface Note extends Hit {
  part: string
  pitch: number
  durationBeats: number
  groups: readonly string[]
  origins: readonly string[]
}

interface Passage {
  beats: number
  notes: readonly Note[]
}

// Reuse the rhythm without copying a particular instrument's pitch or duration.
function play(rhythm: Rhythm, voice: {
  part: string
  pitches: readonly number[]
  durationBeats: number
}): Passage {
  if (voice.pitches.length !== rhythm.hits.length) throw new RangeError("Supply one pitch per hit")
  return {
    beats: rhythm.beats,
    notes: rhythm.hits.map((hit, i) => ({
      ...hit, part: voice.part, pitch: voice.pitches[i]!, durationBeats: voice.durationBeats,
      groups: [voice.part], origins: [hit.source, voice.part + "/" + i],
    })),
  }
}

function together(...parts: Passage[]): Passage {
  return { beats: Math.max(0, ...parts.map(p => p.beats)), notes: parts.flatMap(p => p.notes) }
}

// Give each use of a phrase a stable name, independently of where it starts.
export function sequence(parts: readonly { id: string, music: Passage }[]): Passage {
  let start = 0
  const seen = new Set<string>()
  const notes = parts.flatMap(({ id, music }) => {
    if (seen.has(id)) throw new RangeError("Duplicate section " + id)
    seen.add(id)
    const placed = music.notes.map(n => ({
      ...n, beat: start + n.beat, groups: [id, ...n.groups],
    }))
    start += music.beats
    return placed
  })
  return { beats: start, notes }
}

const pulse: Rhythm = {
  beats: 8,
  hits: [0, 2, 4, 6].map((beat, i) => ({
    beat, offsetSeconds: 0, strength: 0.7, source: "pulse/" + i,
  })),
}

// C F F C. In the return, the third chord's A falls to Ab.
// These are named lines of one voicing. Any of them can be selected on its own.
export function verse({ borrow = false, rhythm = pulse } = {}): Passage {
  const lines = {
    bass: [48, 41, 41, 48], tenor: [55, 53, 53, 55],
    middle: [60, 60, 60, 60], alto: [64, 65, 65, 64],
    top: [67, 69, borrow ? 68 : 69, 67],
  }
  return together(...Object.entries(lines).map(([part, pitches]) =>
    play(rhythm, { part, pitches, durationBeats: 1.9 })))
}

// One hand movement can affect several voices. Preserve the start in score time.
export function sweep(music: Passage, delays: ReadonlyMap<string, number>): Passage {
  return { ...music, notes: music.notes.map(n => {
    const delay = delays.get(n.part)
    if (delay === undefined) return n
    return { ...n, offsetSeconds: n.offsetSeconds + delay, origins: [...n.origins, "sweep/" + n.part] }
  }) }
}

export const song = sequence([
  { id: "opening", music: verse() },
  { id: "return", music: sweep(verse({ borrow: true }), new Map([
    ["tenor", 0.02], ["middle", 0.05], ["alto", 0.09], ["top", 0.18],
  ])) },
])

// A listener or throwaway display can ask these questions outside the composition.
export function schedule(music: Passage, bpm: number) {
  if (!Number.isFinite(bpm) || bpm <= 0) throw new RangeError("Invalid tempo")
  return music.notes.map(n => ({
    ...n, id: JSON.stringify([...n.groups, n.source]),
    start: n.beat * 60 / bpm + n.offsetSeconds,
    duration: n.durationBeats * 60 / bpm,
  })).sort((a, b) => a.start - b.start)
}
