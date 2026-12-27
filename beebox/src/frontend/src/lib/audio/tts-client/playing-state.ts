import { wakeWord } from "../../device-settings";
import { holdSpeakingLock } from "../speaking-lock";

/** Whether the speech client is speaking, for this tab's listeners and, by a lock while a wake word is on for this browser, for other tabs. */
export class PlayingState {
  value = false;
  private releaseLock: () => void = () => {};
  private readonly listeners = new Set<(playing: boolean) => void>();

  set(value: boolean): void {
    if (this.value === value) return;
    this.value = value;
    this.releaseLock();
    this.releaseLock = value && wakeWord.get() !== "off" ? holdSpeakingLock() : () => {};
    for (const listener of this.listeners) listener(value);
  }

  /**
   * Follow whether the client is speaking or about to (`true` comes before the
   * audio is fetched). It goes `false` briefly between two segments.
   */
  follow(listener: (playing: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.value);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
