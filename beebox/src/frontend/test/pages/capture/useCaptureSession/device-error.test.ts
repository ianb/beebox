// # A camera or microphone that does not start
//
// The browser's own messages read alike for a browser the operating system
// blocks, a busy camera, and an unplugged one, and none says what to do
// (issue 2026-11-16-desktop-capture-permission-error-with-permission-granted).
// The error's name, which tells them apart, goes to the log.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { openSavedOrDefault, reportDeviceError } from "../../../../src/pages/capture/useCaptureSession/device-error.js";
import { consoleLines } from "../../../../../../test/helpers/console-lines.js";

void test("a cause with a remedy gives the remedy; the log keeps the browser's words", async (t) => {
  const warnings = consoleLines(t, "warn");
  const banner = (name: string, message: string) =>
    reportDeviceError("Camera access failed", { error: new DOMException(message, name), device: "default", kind: "camera" });

  t.check(banner("NotAllowedError", "Permission denied by system"), "Allow this browser to use the camera in System Settings, Privacy & Security.");
  t.check(warnings(), ["[capture] Camera access failed: NotAllowedError: Permission denied by system (requested the default device)"]);
  t.check(banner("NotReadableError", "Could not start video source"), "Another app is using the camera.");
  // The site's own permission was refused: System Settings would not help.
  t.check(banner("NotAllowedError", "Permission denied"), "Camera access failed: Permission denied");
});

/** Devices where only `connected` ids open; `null` is the default device. */
function devices(connected: (string | null)[], failure: DOMException) {
  const asked: (string | null)[] = [];
  const open = async (id: string | null): Promise<void> => {
    asked.push(id);
    if (!connected.includes(id)) throw failure;
  };
  return { asked, open };
}

void test("a saved device that is not connected gives way to the default; any other failure does not", async (t) => {
  const warnings = consoleLines(t, "warn");
  const missing = devices([null], new DOMException("Requested device not found", "NotFoundError"));
  t.check(await openSavedOrDefault("desk-cam", { kind: "camera", open: missing.open }), { savedMissing: true });
  t.check(missing.asked, ["desk-cam", null]);
  t.check(warnings(), ["[capture] Saved camera is not connected, trying the default: NotFoundError: Requested device not found (requested the saved device)"]);

  const connected = devices(["desk-cam", null], new DOMException("unused"));
  t.check(await openSavedOrDefault("desk-cam", { kind: "camera", open: connected.open }), { savedMissing: false });
  t.check(connected.asked, ["desk-cam"]);

  const busy = devices([null], new DOMException("Could not start video source", "NotReadableError"));
  await t.checkThrows(() => openSavedOrDefault("desk-cam", { kind: "camera", open: busy.open }), "NotReadableError: Could not start video source");
  t.check(busy.asked, ["desk-cam"]);
});
