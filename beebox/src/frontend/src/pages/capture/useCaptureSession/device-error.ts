import { errorMessage } from "@shared/error-guards";

/**
 * The banner text for a camera or microphone that did not start. Also logs the
 * failure, which reaches the box's client debug log: the banner shows the
 * browser's message only, and the error's name is what tells a blocked browser
 * (`NotAllowedError`) from a busy (`NotReadableError`) or missing
 * (`OverconstrainedError`, `NotFoundError`) device.
 */
export function reportDeviceError(prefix: string, opts: { error: unknown; device: "saved" | "default" | "next" }): string {
  const { error, device } = opts;
  const name = error instanceof Error ? error.name : typeof error;
  console.warn(`[capture] ${prefix}: ${name}: ${errorMessage(error)} (requested the ${device} device)`);
  return `${prefix}: ${error instanceof Error ? error.message : "unknown"}`;
}
