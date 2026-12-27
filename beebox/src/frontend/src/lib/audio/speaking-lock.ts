/**
 * Tells the origin's other tabs that this one makes the box speak, so a wake
 * word listener there does not take the box's voice for a person. A shared Web
 * Lock, held while speech plays; a listener asks who holds it when it hears the
 * phrase. Any number of tabs may speak at once.
 */

const SPEAKING_LOCK_NAME = "bbx-speaking";
/** Sound still in the room, and a phrase at the very end of the speech. */
const TAIL_MS = 500;

/** Hold the lock until the returned function is called, and a moment after. */
export function holdSpeakingLock(): () => void {
  if (typeof navigator === "undefined" || !("locks" in navigator)) return () => {};
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  navigator.locks.request(SPEAKING_LOCK_NAME, { mode: "shared" }, () => held).catch((e: unknown) => {
    console.warn("[speaking-lock] could not hold the lock:", e);
  });
  return () => { setTimeout(release, TAIL_MS); };
}

/** Whether any tab of this origin is speaking, or was a moment ago. */
export async function boxIsSpeaking(): Promise<boolean> {
  const { held } = await navigator.locks.query();
  return held?.some((lock) => lock.name === SPEAKING_LOCK_NAME) ?? false;
}
