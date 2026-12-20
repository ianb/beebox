import { renderNote } from "../src/core/sound/instruments.js";
import { events, sec, startOf, barOf, type Hit, type Voice, type Plan, type Part } from "./score.js";

export type Visit = { start: number; end: number; plan: Plan; pass: number; first: number; recording: boolean };
export function position(visit: Visit, now: number) {
  return visit.first + (now - visit.start) / sec(visit.plan);
}
function drums(lane: number, rate: number) {
  const out = new Float32Array(Math.floor(rate * [0.42, 0.24, 0.16][lane]));
  let last = 0,
    seed = 512;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    if (lane === 0) out[i] = Math.sin(Math.PI * 2 * (48 * t + 1.48 * (1 - Math.exp(-t * 58)))) * Math.exp(-13 * t);
    if (lane === 1) out[i] = (0.52 * noise + 0.47 * Math.sin(1200 * t) * Math.exp(-28 * t)) * Math.exp(-21 * t);
    if (lane === 2) out[i] = (noise - last) * 0.52 * Math.exp(-39 * t);
    last = noise;
  }
  return out;
}

class Band {
  master: GainNode;
  parts: Record<Part, GainNode>;
  monitor: GainNode;
  cache = new Map<string, AudioBuffer>();
  nodes = new Map<AudioBufferSourceNode, { at: number; g: GainNode; part: Part }>();
  constructor(readonly ctx: AudioContext) {
    this.master = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.ratio.value = 4;
    this.master.connect(compressor).connect(ctx.destination);
    this.parts = { Strings: ctx.createGain(), Drums: ctx.createGain(), Bass: ctx.createGain() };
    this.monitor = ctx.createGain();
    for (const node of [...Object.values(this.parts), this.monitor]) node.connect(this.master);
    const delay = ctx.createDelay();
    delay.delayTime.value = 0.27;
    const echo = ctx.createGain();
    echo.gain.value = 0.115;
    this.parts.Strings.connect(delay);
    this.monitor.connect(delay);
    delay.connect(echo).connect(this.master);
  }
  mix(focus: Part, amount: number, level: number) {
    for (const [name, g] of Object.entries(this.parts)) {
      g.gain.setTargetAtTime(name === focus ? 1 : (1 - amount) ** 2, this.ctx.currentTime, 0.016);
    }
    this.master.gain.setTargetAtTime(level, this.ctx.currentTime, 0.012);
  }
  buffer(h: Hit, voice: Voice) {
    const ctx = this.ctx,
      rate = ctx.sampleRate;
    const key = h.part + "/" + (h.part === "Strings" ? voice : "") + "/" + h.pitch;
    let buf = this.cache.get(key);
    if (!buf) {
      const samples =
        h.part === "Drums"
          ? drums(h.lane, rate)
          : renderNote(h.part === "Bass" ? "epiano" : voice, {
              freq: 440 * 2 ** ((h.pitch - 69) / 12),
              sampleRate: rate,
              seconds: 3,
              gain: 1,
            });
      buf = ctx.createBuffer(1, samples.length, rate);
      buf.copyToChannel(samples, 0);
      this.cache.set(key, buf);
    }
    return buf;
  }
  play(h: Hit, voice: Voice, when: number, duration: number, live = false) {
    const ctx = this.ctx,
      source = ctx.createBufferSource(),
      g = ctx.createGain();
    source.buffer = this.buffer(h, voice);
    const scale = h.part === "Drums" ? [0.41, 0.24, 0.115][h.lane] : h.part === "Bass" ? 0.29 : 0.205;
    const at = Math.max(ctx.currentTime, when);
    const volume = scale * h.velocity;
    g.gain.setValueAtTime(volume, at);
    if (h.part !== "Drums") g.gain.setTargetAtTime(0, at + duration, 0.066);
    source.connect(g).connect(live ? this.monitor : this.parts[h.part]);
    source.start(at);
    source.stop(at + duration + 0.42);
    if (!live) this.nodes.set(source, { at, g, part: h.part });
    source.onended = () => {
      this.nodes.delete(source);
      g.disconnect();
      source.disconnect();
    };
  }
  stop(onlyStrings = false) {
    const now = this.ctx.currentTime;
    for (const [source, { at, g, part }] of this.nodes) {
      if (onlyStrings && part !== "Strings") continue;
      if (at > now) source.stop();
      else {
        g.gain.cancelScheduledValues(now);
        g.gain.setTargetAtTime(0, now, 0.01);
        source.stop(now + 0.055);
      }
      this.nodes.delete(source);
    }
  }
}

// Audio time is authoritative. UI and input look back into a short visit history.
export class Player {
  band?: Band;
  history: Visit[] = [];
  active = false;
  heldBeat = 0;
  timer = 0;
  cursor = 0;
  pending: ReturnType<typeof events> = [];
  pass = 0;
  recordNext = false;
  constructor(
    readonly plan: () => Plan,
    readonly boundary: (old: Visit) => void,
    readonly onMix: () => void,
  ) {}
  unlock() {
    if (!this.band) {
      this.band = new Band(new AudioContext({ latencyHint: "interactive" }));
      this.onMix();
    }
    if (this.band.ctx.state !== "running") void this.band.ctx.resume();
    return this.band;
  }
  get ctx() {
    return this.band!.ctx;
  }
  time(stamp = performance.now()) {
    const pair = this.ctx.getOutputTimestamp?.();
    return pair?.performanceTime && pair.contextTime !== undefined
      ? Math.min(this.ctx.currentTime, pair.contextTime + (stamp - pair.performanceTime) / 1000)
      : this.ctx.currentTime + (stamp - performance.now()) / 1000;
  }
  current(stamp?: number) {
    if (!this.active) return null;
    const now = this.time(stamp);
    const visit = this.history.findLast((v) => v.start <= now) ?? this.history[0];
    return { visit, beat: Math.min(visit.plan.to * 4 - 0.00001, position(visit, Math.max(now, visit.start))) };
  }
  beat() {
    return this.current()?.beat ?? this.heldBeat;
  }
  begin(beat: number, count = false) {
    this.unlock();
    if (this.active) this.pause();
    this.active = true;
    this.history = [];
    const s = sec(this.plan());
    const now = this.ctx.currentTime + 0.06;
    this.queue(now, beat, count);
    if (count) {
      for (let i = 0; i < 4; i++) {
        this.band!.play(
          {
            beat: 0,
            part: "Drums",
            lane: 2,
            pitch: 2,
            velocity: i === 0 ? 1 : 0.64,
            offset: 0,
            duration: 0.1,
            id: "count",
          },
          "epiano",
          now + i * s,
          0.1,
        );
      }
    }
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 23);
  }
  pause() {
    if (!this.active) return;
    this.heldBeat = Math.max(0, this.beat());
    this.active = false;
    clearInterval(this.timer);
    this.band!.stop();
  }
  private queue(start: number, beat: number, count = false) {
    const p = this.plan();
    const first = count ? beat - 4 : beat;
    const end = start + (p.to * 4 - first) * sec(p);
    const recording = this.recordNext;
    this.recordNext = false;
    this.history.push({ start, end, first, plan: p, pass: ++this.pass, recording });
    if (this.history.length > 12) this.history.shift();
    this.pending = events(p)
      .filter((e) => e.hit.beat >= beat)
      .map((e) => ({ ...e, at: Math.max(start, start + e.at + (startOf(p) - first) * sec(p)) }));
    this.cursor = 0;
  }
  swap() {
    // Keep ringing notes and the backing clock. Replace only unqueued attacks.
    const v = this.history.at(-1)!;
    const now = this.ctx.currentTime;
    const next = this.plan();
    const remaining = events(next).map((e) => ({
      ...e,
      at: v.start + e.at + (startOf(next) - v.first) * sec(next),
    }));
    const scheduled = new Set(this.pending.slice(0, this.cursor).map((e) => e.hit.id));
    this.pending = remaining.filter((e) => e.at >= now && !scheduled.has(e.hit.id));
    this.cursor = 0;
    v.plan = next;
    this.tick();
  }
  punch() {
    const v = this.history.at(-1)!;
    v.recording = true;
    this.band!.stop(true);
  }
  private tick() {
    const now = this.ctx.currentTime,
      until = now + 0.1;
    for (;;) {
      const v = this.history.at(-1)!;
      while (this.cursor < this.pending.length) {
        const { hit, at } = this.pending[this.cursor];
        if (at >= until) break;
        this.cursor++;
        if (at < now - 0.038 || at >= v.end) continue;
        if (v.recording && hit.part === "Strings" && barOf(hit.beat) >= v.plan.from) continue;
        this.band!.play(hit, hit.voice ?? v.plan.edition.voice, at, hit.duration * sec(v.plan));
      }
      // Reserve one scheduler interval plus a margin for finalizing the take.
      if ((v.recording ? now + 0.04 : until) < v.end) break;
      this.boundary(v);
      const p = this.plan();
      this.queue(Math.max(now, v.end), startOf(p));
    }
  }
}
