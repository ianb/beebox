/** How long an upload has left, from how fast it has moved lately. */

/** Speed is measured over this much of the recent past, so a change of network shows. */
const WINDOW_MS = 20_000;
/** Less movement than this says nothing about the speed. */
const MIN_SPAN_MS = 5_000;

/** Feed it the bytes sent so far; it answers with the seconds left, or undefined while it cannot tell. */
export function startTimeLeft(totalBytes: number): (sentBytes: number) => number | undefined {
  const samples: Array<{ at: number; bytes: number }> = [];
  return (bytes) => {
    const at = Date.now();
    samples.push({ at, bytes });
    while (samples[0] !== undefined && at - samples[0].at > WINDOW_MS) samples.shift();
    const oldest = samples[0];
    if (oldest === undefined || at - oldest.at < MIN_SPAN_MS || bytes <= oldest.bytes) return;
    return ((totalBytes - bytes) * (at - oldest.at)) / (bytes - oldest.bytes) / 1000;
  };
}

export function timeLeftLabel(seconds: number): string {
  if (seconds < 60) return "less than a minute left";
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `about ${String(minutes)} min left`;
  return `about ${String(Math.round(minutes / 60))} hours left`;
}
