import type { WatchDir } from "../../../src/core/box/file-watcher.js";

/**
 * A `watchDir` the test drives. Real notifications arrive whenever the
 * platform gets to them — seconds late on a loaded host — so a test of what
 * the watcher *does* with an event fires that event itself, then awaits
 * `watcher.settled()` for the reconcile it queued. `fire` throws for a
 * directory with no live watch: the platform would deliver nothing there, so
 * a test that fires one has a wrong premise.
 *
 * Tests that only read the watched set use it too. Which directories get
 * watched is this module's walk and filters; a real handle adds nothing there,
 * and on macOS each one costs a round-trip to the shared FSEvents thread to
 * open and again to close, which a loaded host stretches to seconds.
 */
export function fakeWatch(): { watchDir: WatchDir; fire(args: { dir: string; event: string; filename: string }): void } {
  const live = new Map<string, (event: string, filename: string | null) => void>();
  return {
    watchDir: (dir, listener) => {
      live.set(dir, listener);
      return { close: () => { live.delete(dir); }, on: () => null };
    },
    fire({ dir, event, filename }) {
      const listener = live.get(dir);
      if (!listener) throw new Error(`no live watch on ${dir}`);
      listener(event, filename);
    },
  };
}
