import { errorMessage } from "@shared/error-guards";

export type CaptureDeviceKind = "camera" | "microphone";
type RequestedDevice = "saved" | "default" | "next";

interface DeviceFailure { error: unknown; device: RequestedDevice; kind: CaptureDeviceKind }

/** An `OverconstrainedError` is not an `Error` in every browser, so read the name off the object. */
function errorName(error: unknown): string {
  return typeof error === "object" && error !== null && "name" in error && typeof error.name === "string" ? error.name : typeof error;
}

function logDeviceError(prefix: string, { error, device }: DeviceFailure): void {
  console.warn(`[capture] ${prefix}: ${errorName(error)}: ${errorMessage(error)} (requested the ${device} device)`);
}

/**
 * What the person can do about it, for the causes that have an answer.
 * `NotAllowedError` alone does not mean the system: a browser gives it for a
 * refused site permission too, and only Chrome's "by system" tells them apart.
 */
function remedy({ error, kind }: DeviceFailure): string | null {
  const name = errorName(error);
  if (name === "NotAllowedError" && /\bby system\b/i.test(errorMessage(error))) {
    return `Allow this browser to use the ${kind} in System Settings, Privacy & Security.`;
  }
  return name === "NotReadableError" ? `Another app is using the ${kind}.` : null;
}

/**
 * The banner text for a camera or microphone that did not start. Also logs the
 * failure, with the error's name, which reaches the box's client debug log.
 */
export function reportDeviceError(prefix: string, failure: DeviceFailure): string {
  logDeviceError(prefix, failure);
  return remedy(failure) ?? `${prefix}: ${errorMessage(failure.error)}`;
}

/**
 * Open the saved device, or the default one when the saved one is not
 * connected. The saved choice is left alone, so the next start tries it again.
 * Any other failure, or a failure of the default, is thrown.
 */
export async function openSavedOrDefault(
  savedId: string | null,
  { kind, open }: { kind: CaptureDeviceKind; open: (deviceId: string | null) => Promise<void> },
): Promise<{ savedMissing: boolean }> {
  if (savedId === null) {
    await open(null);
    return { savedMissing: false };
  }
  try {
    await open(savedId);
    return { savedMissing: false };
  } catch (error) {
    if (!["OverconstrainedError", "NotFoundError"].includes(errorName(error))) throw error;
    logDeviceError(`Saved ${kind} is not connected, trying the default`, { error, device: "saved", kind });
  }
  await open(null);
  return { savedMissing: true };
}
