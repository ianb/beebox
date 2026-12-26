// # A camera or microphone that does not start leaves a log line
//
// The banner shows the browser's message, which reads alike for a browser the
// operating system blocks, a busy camera, and an unplugged one. The error's
// name tells them apart, and nothing recorded it
// (issue 2026-11-16-desktop-capture-permission-error-with-permission-granted).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { reportDeviceError } from "../../../../src/pages/capture/useCaptureSession/device-error.js";
import { consoleLines } from "../../../../../../test/helpers/console-lines.js";

void test("the banner keeps the browser's message; the log adds the error name and which device", async (t) => {
  const warnings = consoleLines(t, "warn");
  const error = new DOMException("Permission denied by system", "NotAllowedError");
  t.check(reportDeviceError("Camera access failed", { error, device: "default" }), "Camera access failed: Permission denied by system");
  t.check(warnings(), ["[capture] Camera access failed: NotAllowedError: Permission denied by system (requested the default device)"]);
});
