/**
 * Listens for one wake phrase in the page and reports a {@link Wake}. All
 * scoring happens in this browser (`engine/worker.ts`); no audio leaves the
 * device from here.
 *
 * It holds the microphone only while wanted (page visible, nobody dictating)
 * and while it owns the origin's microphone lock, so one tab listens at a time.
 * It does not score while the box makes sound, and drops a wake heard while
 * another tab does, so the box cannot wake itself.
 *
 * The model loads before the microphone opens, so an open one always listens.
 *
 * After a wake it keeps recording until dictation's own microphone delivers and
 * takes the pre-roll, so the words said in between are not lost.
 */

import { MIC_LOCK_NAME, onMicClaimedElsewhere } from "../../mic-tab-lock";
import { boxIsSpeaking } from "../../speaking-lock";
import { openWakeMic, type WakeMic } from "./mic";
import { WAKE_PHRASES, type WakePhrase } from "../phrases";
import type { WakeWorkerReply, WakeWorkerRequest } from "../protocol";
import { StepHistory } from "./step-history";
import type { Wake } from "../wake";

export type WakeStatus =
  /** Not listening, for a reason the page shows elsewhere (hidden, dictating). */
  | "idle"
  | "loading"
  | "listening"
  /** The microphone is open, but the box speaks, so the phrase would not count. */
  | "box-speaking"
  | "another-tab"
  | "needs-touch"
  | "denied"
  | "no-microphone"
  | "failed"
  | "too-slow";

/** Statuses that wait for something to change instead of holding a microphone. */
const STOPPED: ReadonlySet<WakeStatus> = new Set(["denied", "no-microphone", "failed", "too-slow"]);

/** Speaker sound and its echo fade out before scoring starts again. */
const SOUND_TAIL_MS = 500;
/** Waiting longer than this for the lock means another tab listens or dictates. */
const LOCK_NOTICE_MS = 1000;
/** Lets the tab that claimed the microphone take the lock first. */
const YIELD_MS = 500;
const HANDOVER_LIMIT_MS = 10_000;
/** Two seconds of unscored audio: drop it and start over. */
const MAX_WAITING_STEPS = 25;
const DROPS_TOO_SLOW = 3;
const DROP_WINDOW_MS = 60_000;

const delay = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

function statusOfMicError(e: unknown): WakeStatus {
  const name = e instanceof Error || e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") return "denied";
  if (name === "NotFoundError") return "no-microphone";
  return "failed";
}

class WakeUnsupportedError extends Error {
  constructor() {
    super("This browser has no Web Locks, so two tabs could listen at once");
    this.name = "WakeUnsupportedError";
  }
}

export class WakeListener {
  private readonly history = new StepHistory();
  private wanted = false;
  /** Aborts the current listening session: its lock, microphone and callbacks. */
  private session: AbortController | null = null;
  private mic: WakeMic | null = null;
  private worker: Worker | null = null;
  private ready: Promise<void> = Promise.resolve();
  private markReady: () => void = () => {};
  private status: WakeStatus = "idle";
  private sounding = false;
  private soundTail: ReturnType<typeof setTimeout> | null = null;
  private epoch = 1;
  private step = 0;
  private waiting = 0;
  private drops: number[] = [];
  private handover: ReturnType<typeof setTimeout> | null = null;
  private readonly stopWatchingClaims: () => void;

  constructor(private readonly options: {
    phrase: WakePhrase;
    onWake: (wake: Wake, score: number) => void;
    onStatus: (status: WakeStatus) => void;
  }) {
    this.stopWatchingClaims = onMicClaimedElsewhere(() => {
      if (this.session === null) return;
      this.endSession();
      void delay(YIELD_MS).then(() => this.update());
    });
  }

  /** Whether the page wants listening now: visible, and nobody dictating. */
  setWanted(wanted: boolean): void {
    this.wanted = wanted;
    // Dictation has started from the wake; the microphone stays until it takes
    // the pre-roll. A return to wanted means that dictation is over.
    if (!wanted && this.handover !== null) return;
    this.endHandover();
    this.update();
  }

  /** The box is making sound, or has stopped. */
  setSounding(sounding: boolean): void {
    if (this.soundTail !== null) clearTimeout(this.soundTail);
    this.soundTail = null;
    if (sounding) {
      this.sounding = true;
      this.forget();
      this.showListening();
    } else if (this.sounding) {
      this.soundTail = setTimeout(() => {
        this.sounding = false;
        this.showListening();
      }, SOUND_TAIL_MS);
    }
  }

  /** Try again after a status that waits: permission given, device plugged in, or a person asked. */
  retry(): void {
    if (!STOPPED.has(this.status)) return;
    this.setStatus("idle");
    this.drops = [];
    this.update();
  }

  /** A touch or a key: some browsers only then let audio run. */
  touched(): void {
    if (this.status === "needs-touch") this.mic?.resume();
  }

  dispose(): void {
    this.wanted = false;
    this.endHandover();
    this.endSession();
    this.stopWatchingClaims();
    if (this.soundTail !== null) clearTimeout(this.soundTail);
    this.stopWorker();
  }

  private setStatus(status: WakeStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus(status);
  }

  /** Bring the session in line with what the page wants. */
  private update(): void {
    if (!this.wanted) {
      this.endSession();
      if (!STOPPED.has(this.status)) this.setStatus("idle");
      return;
    }
    if (this.session !== null || STOPPED.has(this.status)) return;
    const session = new AbortController();
    this.session = session;
    this.setStatus("loading");
    this.listen(session.signal).catch((e: unknown) => {
      if (!session.signal.aborted) this.stopWith(statusOfMicError(e), e);
    });
  }

  private endSession(): void {
    this.session?.abort();
    this.session = null;
    this.mic = null;
    this.forget();
    this.history.clear();
  }

  private stopWith(status: WakeStatus, cause?: unknown): void {
    if (status === "failed") console.warn("[wake-word] stopped listening:", cause);
    this.endSession();
    this.setStatus(status);
  }

  private async listen(signal: AbortSignal): Promise<void> {
    // Every browser that gives a page a microphone and runs the models has it.
    if (!("locks" in navigator)) throw new WakeUnsupportedError();
    const notice = setTimeout(() => {
      if (!signal.aborted) this.setStatus("another-tab");
    }, LOCK_NOTICE_MS);
    try {
      await navigator.locks.request(MIC_LOCK_NAME, { signal }, async () => {
        clearTimeout(notice);
        await this.listenWithLock(signal);
      });
    } finally {
      clearTimeout(notice);
    }
  }

  /** Listen until `signal` aborts. */
  private async listenWithLock(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    const ended = new Promise<void>((resolve) => { signal.addEventListener("abort", () => resolve(), { once: true }); });
    this.setStatus("loading");
    await Promise.race([this.loadWorker(), ended]);
    // `ended` also here: an unanswered permission question must not keep the
    // lock. A late answer finds the signal aborted and closes the microphone.
    const mic = await Promise.race([ended.then(() => null), openWakeMic({
      signal,
      onStep: (samples) => this.onStep(samples),
      onRunningChange: () => this.showListening(),
      onLost: () => {
        if (signal.aborted) return;
        this.endSession();
        this.update();
      },
    })]);
    if (mic === null) return;
    this.mic = mic;
    if (!mic.running()) {
      mic.resume();
      await Promise.race([delay(LOCK_NOTICE_MS), ended]);
    }
    this.showListening();
    await ended;
  }

  private showListening(): void {
    // Null once the session ended, also while waiting for the audio to start.
    if (this.mic === null || STOPPED.has(this.status)) return;
    if (!this.mic.running()) this.setStatus("needs-touch");
    else this.setStatus(this.sounding ? "box-speaking" : "listening");
  }

  /** Resolves when the models are ready. A failure ends the session instead (`onReply`). */
  private loadWorker(): Promise<void> {
    if (this.worker === null) this.startWorker();
    return this.ready;
  }

  private startWorker(): void {
    this.ready = new Promise((resolve) => { this.markReady = resolve; });
    const worker = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
    this.worker = worker;
    worker.addEventListener("message", (event: MessageEvent<WakeWorkerReply>) => this.onReply(event.data));
    worker.addEventListener("error", (event) => {
      this.stopWorker();
      this.stopWith("failed", event.message);
    });
    this.post({ type: "load", phrase: this.options.phrase });
  }

  private stopWorker(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  private post(request: WakeWorkerRequest): void {
    this.worker?.postMessage(request, request.type === "audio" ? [request.samples] : []);
  }

  private onReply(reply: WakeWorkerReply): void {
    if (reply.type === "ready") {
      this.markReady();
    } else if (reply.type === "failed") {
      this.stopWorker();
      this.stopWith("failed", reply.error);
    } else if (reply.epoch === this.epoch) {
      this.waiting -= 1;
      if (reply.score >= WAKE_PHRASES[this.options.phrase].threshold) void this.wake(reply);
    }
  }

  /** Start over: no score of audio heard so far counts any more. */
  private forget(): void {
    this.epoch += 1;
    this.waiting = 0;
  }

  private onStep(samples: ArrayBuffer): void {
    this.step += 1;
    this.history.push(this.step, samples);
    if (this.sounding || this.handover !== null) return;
    if (this.waiting >= MAX_WAITING_STEPS && this.fallBehind()) return;
    this.waiting += 1;
    this.post({ type: "audio", epoch: this.epoch, step: this.step, samples: samples.slice(0) });
  }

  /** Drop the audio that waits. True when it happened so often that listening stopped. */
  private fallBehind(): boolean {
    this.forget();
    const now = Date.now();
    this.drops = [...this.drops.filter((at) => now - at < DROP_WINDOW_MS), now];
    if (this.drops.length < DROPS_TOO_SLOW) return false;
    console.warn("[wake-word] this device cannot score audio as fast as it arrives; stopped");
    this.stopWith("too-slow");
    return true;
  }

  private async wake({ step, score }: { step: number; score: number }): Promise<void> {
    this.forget();
    const { epoch } = this;
    if (await boxIsSpeaking()) return;
    // Speech began, or the session ended, while we asked: both start a new epoch.
    if (this.epoch !== epoch || this.session === null || this.handover !== null) return;
    this.handover = setTimeout(() => {
      this.endHandover();
      this.update();
    }, HANDOVER_LIMIT_MS);
    const { label } = WAKE_PHRASES[this.options.phrase];
    this.options.onWake({ phrase: label, takePreroll: () => this.takePreroll(step) }, score);
  }

  private takePreroll(detectedStep: number): ArrayBuffer[] {
    // Not ours any more: dictation came too late, or the listener was turned off.
    if (this.handover === null) return [];
    const frames = this.history.prerollFrom(detectedStep);
    this.endHandover();
    this.update();
    return frames;
  }

  private endHandover(): void {
    if (this.handover !== null) clearTimeout(this.handover);
    this.handover = null;
  }
}
