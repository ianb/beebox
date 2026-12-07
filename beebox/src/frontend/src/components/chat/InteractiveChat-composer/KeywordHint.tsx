import { useEffect, useState } from "react";

/**
 * Spoken phrases surfaced while there's transcribed text to act on — each a
 * representative phrasing of an action in speech-keywords.ts (alternates like
 * "start over", "stop listening", "deliver the message" work too). Ordered so
 * the rotation leads with the one the user most likely wants next.
 */
const WITH_TEXT_HINTS = ['"send message"', '"send checkpoint"', '"over and out"', '"erase message"', '"cancel message"', '"microphone off"'] as const;
/** Before anything is said, only ending the session is meaningful. */
const EMPTY_HINTS = ['"microphone off"'] as const;
/** The keyboard's way to do the same (shortcuts.ts), rotated in second where there is a keyboard. */
const KEYS_HINT = "Enter sends · Esc stops";
const ROTATE_MS = 10000;

/**
 * Rotating one-phrase reminder of the voice keywords, shown while the mic
 * is live (pattern borrowed from memory-atlas's speech control). Keeps the
 * keyword set discoverable without a help page: a single quoted phrase at a
 * time, cycling slowly, filtered to what's actually valid — send/erase/
 * cancel only appear once there's text for them to act on. Positioned by
 * MicStatus alongside the volume bars.
 */
export function KeywordHint({ hasText, keys }: { hasText: boolean; keys: boolean }) {
  const spoken: readonly string[] = hasText ? WITH_TEXT_HINTS : EMPTY_HINTS;
  const hints = keys ? [...spoken.slice(0, 1), KEYS_HINT, ...spoken.slice(1)] : spoken;
  // Restart the cycle when the context flips so the first hint shown is the
  // list's most useful one ("send message" as soon as there's text), not an
  // arbitrary mid-rotation entry.
  return <RotatingHint hints={hints} restartOn={hasText} className="text-warm-700 bg-warm-50 px-1.5 py-0.5 rounded" />;
}

/**
 * The live-text-paused chip's second line: spoken commands cannot be heard,
 * and where there is a keyboard the keys rotate in, since they still work.
 */
export function LivePausedHint({ keys }: { keys: boolean }) {
  const hints = keys ? ["spoken commands unavailable", KEYS_HINT] : ["spoken commands unavailable"];
  return <RotatingHint hints={hints} restartOn={keys} className="text-warm-700" />;
}

/** One phrase of `hints` at a time, every ROTATE_MS, starting over when `restartOn` changes. */
function RotatingHint({ hints, restartOn, className }: { hints: readonly string[]; restartOn: boolean; className: string }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setTick(0);
    const id = setInterval(() => setTick((t) => t + 1), ROTATE_MS);
    return () => clearInterval(id);
  }, [restartOn]);
  // The shown phrase and a hidden copy of every phrase share one grid cell,
  // so the box keeps the widest phrase's size as the hint rotates.
  return (
    <div className={`grid text-xs whitespace-nowrap ${className}`}>
      <span className="col-start-1 row-start-1">{hints[tick % hints.length]}</span>
      {hints.map((hint) => <span key={hint} aria-hidden="true" className="col-start-1 row-start-1 invisible">{hint}</span>)}
    </div>
  );
}
