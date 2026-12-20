import { TICKS_PER_SECOND } from "../../core/motion/clock.js";

/** A long recording supplies time to the animation. Its samples never enter the model. */
export class Soundtrack {
  readonly #audio: HTMLAudioElement;
  readonly #pause: () => void;
  #request = 0;
  error = "";

  constructor(audio: HTMLAudioElement, pause: () => void) {
    this.#audio = audio;
    this.#pause = pause;
    audio.onended = pause;
    audio.onerror = () => {
      this.error = "Could not load soundtrack";
      pause();
    };
  }

  get src(): string { return this.#audio.src; }
  get tick(): number { return Math.floor(this.#audio.currentTime * TICKS_PER_SECOND); }
  get durationTicks(): number {
    const seconds = this.#audio.duration;
    return Number.isFinite(seconds) ? Math.floor(seconds * TICKS_PER_SECOND) : 0;
  }
  get muted(): boolean { return this.#audio.muted; }
  set muted(value: boolean) { this.#audio.muted = value; }
  get volume(): number { return this.#audio.volume; }
  set volume(value: number) { this.#audio.volume = value; }

  seek(tick: number): void {
    this.#audio.currentTime = tick / TICKS_PER_SECOND;
  }

  play(): void {
    const request = ++this.#request;
    this.error = "";
    void this.#audio.play().catch(() => {
      // A later pause or disposal also interrupts a pending play().
      if (request !== this.#request) return;
      this.error = this.#audio.error ? "Could not load soundtrack" : "Press Play to start audio";
      this.#pause();
    });
  }

  pause(): void {
    this.#request++;
    this.#audio.pause();
  }

  dispose(): void {
    this.pause();
    this.#audio.onended = this.#audio.onerror = null;
    this.#audio.removeAttribute("src");
    this.#audio.load();
  }
}
