/**
 * The figure module's request token (plan:canvas-loop-tiles, Track 3): a
 * figure reloads its module on mount, on an edit and on a reconnect, and the
 * loads can finish out of order. Only the latest load may set the module, the
 * notice or the loading state, so a module never runs beside still images
 * meant for another compile of its code.
 */
import type { Result } from "@shared/result";

export class LatestLoad {
  #latest = 0;

  /** Run `load`; `apply` hears its outcome only when no later `run` or `supersede` started meanwhile. Returns whether it did. */
  async run<T>(load: () => Promise<T>, apply: (outcome: Result<T, unknown>) => void): Promise<boolean> {
    const mine = ++this.#latest;
    let outcome: Result<T, unknown>;
    try {
      outcome = { ok: true, value: await load() };
    } catch (error) {
      outcome = { ok: false, error };
    }
    if (mine !== this.#latest) return false;
    apply(outcome);
    return true;
  }

  /** A load in flight applies nothing: the caller has settled the state another way. */
  supersede(): void {
    this.#latest++;
  }
}
