// The work. Positions are absolute quarter-note beats. Feel is stored separately.
export const voices = ["epiano", "kalimba", "marimba"] as const;
export type Voice = (typeof voices)[number];
export const parts = ["Strings", "Bass", "Drums"] as const;
export type Part = (typeof parts)[number];
export type Hit = {
  voice?: Voice;
  beat: number;
  lane: number;
  velocity: number;
  part: Part;
  pitch: number;
  offset: number;
  duration: number;
  id: string;
};
export type Edition = { name: string; hits: Hit[]; voice: Voice };
export type Plan = { from: number; to: number; lead: boolean; bpm: number; edition: Edition };
export type Take = { id: string; name: string; voice: Voice; hits: Hit[] };
export const keys = "asdfg";
export const title = "Evening Tide";
export const barLength = 4;
export const chords = [
  ["Cmaj7", 36, 48, 55, 59, 64, 67],
  ["Am7", 33, 48, 52, 57, 60, 67],
  ["Fmaj7", 29, 48, 53, 57, 64, 69],
  ["G6", 31, 47, 52, 55, 62, 67],
  ["Cmaj7", 36, 48, 55, 59, 64, 71],
  ["Am7", 33, 48, 52, 57, 60, 69],
  ["Fm", 29, 48, 53, 56, 65, 68],
  ["C", 36, 48, 52, 55, 64, 67],
] as const;
export const bars = chords.length;
export const noteName = (n: number) =>
  ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"][n % 12] + (Math.floor(n / 12) - 1);
export const chordAt = (beat: number) => chords[Math.max(0, Math.min(bars - 1, Math.floor(beat / 4)))];
export const stringAt = (beat: number, lane: number) => Number(chordAt(beat)[lane + 2]);
export const barOf = (beat: number) => Math.floor(beat / 4);
export const startOf = (p: Plan) => (p.from - (p.lead && p.from > 0 ? 1 : 0)) * 4;
export const sec = (p: Plan) => 60 / p.bpm;

export function compose(swept: boolean): Edition {
  const hits: Hit[] = [];
  for (const [bar, chord] of chords.entries()) {
    const at = bar * 4;
    function add(part: Part, lane: number, t: number, pitch: number, v: number, len: number, offset = 0) {
      const id = [bar < 4 ? "opening" : "return", bar + 1, part, lane, t].join("/");
      hits.push({ part, lane, beat: at + t, pitch, velocity: v, duration: len, offset, id });
    }
    const attack = bar === 6 ? [0, 0.036, 0.095, 0.19, 0.42] : [0, 0.016, 0.053, 0.083, 0.126];
    for (let lane = 0; lane < 5; lane++) {
      add(
        "Strings",
        lane,
        0,
        stringAt(at, lane),
        [0.56, 0.43, 0.49, 0.6, 0.82][lane],
        2.7,
        swept ? attack[lane] : 0,
      );
    }
    const answer = [3, 4, 2, 3, 3, 2, 4, 3][bar];
    if (bar !== 7) {
      add("Strings", answer, 2.5, stringAt(at, answer), 0.46, 0.88, 0.019);
      add("Strings", answer - 1, 3.25, stringAt(at, answer - 1), 0.38, 0.65, 0.033);
    }
    add("Bass", 0, 0, chord[1], 0.84, 1.45);
    add("Bass", 0, 1.75, chord[1] + 12, 0.34, 0.38, 0.022);
    add("Bass", 0, 2.5, chord[1] + 7, 0.61, 0.94, 0.009);
    add("Drums", 0, 0, 0, 0.84, 0.35);
    add("Drums", 0, 2.5, 0, 0.67, 0.35);
    for (const t of [1, 3]) add("Drums", 1, t, 1, 0.52, 0.21, 0.026);
    for (let i = 0; i < 8; i++) add("Drums", 2, i / 2, 2, i % 2 ? 0.25 : 0.45, 0.13, i % 2 ? 0.041 : 0);
  }
  return { name: swept ? "Hand sweep" : "Original", hits, voice: "epiano" };
}

export function applyTake(base: Edition, take: Take): Edition {
  // Only replace bars that actually received strikes. Keep the accompaniment.
  const touched = new Set(take.hits.map((h) => barOf(h.beat)));
  return {
    name: take.name,
    voice: base.voice,
    hits: [
      ...base.hits.filter((h) => h.part !== "Strings" || !touched.has(barOf(h.beat))),
      ...take.hits.map((h) => ({ ...h, voice: take.voice })),
    ],
  };
}
export function events(plan: Plan) {
  const lo = startOf(plan),
    hi = plan.to * 4;
  return plan.edition.hits
    .filter((h) => h.beat >= lo && h.beat < hi)
    .map((hit) => ({ hit, at: (hit.beat - lo) * sec(plan) + hit.offset }))
    .sort((a, b) => a.at - b.at);
}

// An agent sends rendered events, never browser code. Validate before playback.
export function validEdition(e: Edition): boolean {
  return (
    !!e &&
    typeof e.name === "string" &&
    e.name.startsWith("Mix ") &&
    e.name.length < 70 &&
    voices.includes(e.voice) &&
    Array.isArray(e.hits) &&
    e.hits.length > 0 &&
    e.hits.length <= 2500 &&
    e.hits.every(
      (h) =>
        h &&
        typeof h.id === "string" &&
        parts.includes(h.part) &&
        (!h.voice || voices.includes(h.voice)) &&
        Number.isInteger(h.lane) &&
        h.lane >= 0 &&
        h.lane < 5 &&
        Number.isFinite(h.beat) &&
        h.beat >= 0 &&
        h.beat < 32 &&
        Number.isFinite(h.offset) &&
        Math.abs(h.offset) < 1 &&
        Number.isFinite(h.velocity) &&
        h.velocity >= 0 &&
        h.velocity <= 1 &&
        Number.isFinite(h.duration) &&
        h.duration > 0 &&
        h.duration <= 16 &&
        Number.isInteger(h.pitch) &&
        (h.part === "Drums" ? h.lane < 3 && h.pitch === h.lane : h.pitch >= 24 && h.pitch <= 96),
    )
  );
}
