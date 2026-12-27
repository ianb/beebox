/**
 * The box watcher's way out to the event bus: `file-change` events, throttled
 * per `(event, path)` and bounded in how much bookkeeping they may hold.
 */

/** The part of the event bus this needs. */
interface FileChangeBus {
  emitTransient(type: "file-change", payload: { event: string; path: string; timestamp: string }): void;
}

/** Throttle state for one `(event, path)` key. */
interface EmitWindow {
  timer: ReturnType<typeof setTimeout>;
  /** Another change arrived while the window was open. */
  pending: boolean;
}

export class FileChangeThrottle {
  private readonly windows = new Map<string, EmitWindow>();
  private closed = false;
  private limitReported = false;

  constructor(private readonly opts: {
    boxRoot: string;
    eventBus: FileChangeBus;
    /** How many windows may be open at once; later paths are dropped and reported once. */
    maxWindows: number;
    /** How long one window stays open. */
    windowMs: number;
  }) {}

  /** Whether the next new path would be dropped. */
  isFull(): boolean {
    return this.windows.size >= this.opts.maxWindows;
  }

  /** Report bounded notification degradation once per watcher lifetime. */
  reportLimit(): void {
    if (this.limitReported) return;
    this.limitReported = true;
    console.error(
      `[box-watcher] notification work limit of ${this.opts.maxWindows.toLocaleString("en-US")} reached for ${this.opts.boxRoot}; ` +
        "excess live-update hints are being dropped",
    );
  }

  /**
   * Emit a `file-change`. The first event in a window goes out immediately;
   * anything more inside the window is collapsed into a single further emission
   * when the window closes, so repeated writes stay cheap without a consumer
   * ever being left on stale content.
   */
  emit(event: string, rel: string): void {
    if (this.closed) return;
    const key = `${event}\0${rel}`;

    const open = this.windows.get(key);
    if (open) {
      open.pending = true;
      return;
    }
    if (this.isFull()) {
      this.reportLimit();
      return;
    }

    this.opts.eventBus.emitTransient("file-change", {
      event,
      path: rel,
      timestamp: new Date().toISOString(),
    });

    const timer = setTimeout(() => {
      const window = this.windows.get(key);
      this.windows.delete(key);
      // Trailing edge: a change we collapsed still needs to reach consumers.
      if (window?.pending === true) this.emit(event, rel);
    }, this.opts.windowMs);
    // The watcher must never be the reason a process stays alive.
    timer.unref();
    this.windows.set(key, { timer, pending: false });
  }

  close(): void {
    this.closed = true;
    for (const window of this.windows.values()) clearTimeout(window.timer);
    this.windows.clear();
  }
}
