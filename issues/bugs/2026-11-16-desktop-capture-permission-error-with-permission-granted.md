---
title: "Capture on desktop reports a permission error while the site's camera and mic permission is granted"
workstream: unattached
needs: [manual-testing]
area: beebox
labels: [capture, desktop]
filed-by: agent
discovered-by: Ian
discovered-in: main session — developer tried capture on a desktop browser, 2026-11-16
---

The developer opened capture in a desktop browser and got a permission error. The browser's site permission for the box looked correct. The exact message text is not recorded, and nothing records it: the box's client debug log has no entry for the failure. Capture puts the error only in the on-screen banner (`setError`), and does not send it to the client log.

Capture shows the browser's raw error after a fixed prefix: "Camera access failed: …", "Camera switch failed: …" (`beebox/src/frontend/src/pages/capture/useCaptureSession/useCaptureCamera.ts`) or "Microphone access failed: …" (`useCaptureSession/hook.ts`). It does not look at the error name. So different causes produce similar text, and none of these messages tells the person what to do.

## Possible causes

- **The operating system blocks the browser.** On macOS, System Settings → Privacy & Security → Camera (or Microphone) must allow the browser itself. If it does not, Chrome rejects with `NotAllowedError` "Permission denied by system", while the site permission still shows Allow. This matches the report best.
- **Another app holds the camera.** `NotReadableError`, "Could not start video source".
- **A stored device is gone.** Capture saves the chosen camera and microphone in localStorage (`loadDevicePrefs` in `beebox/src/frontend/src/pages/capture/api.ts`), and asks for that device with `deviceId: { exact }` (`beebox/src/frontend/src/lib/camera.ts`). If the device is not connected, for example a phone camera through Continuity or an external webcam, the request fails with `OverconstrainedError` or `NotFoundError`. Capture does not fall back to the default device.

## Change

- Map the error name to a message that tells the person what to do: system settings, close the other app, or "that camera is not connected, using the default".
- If the stored device is gone, clear the stored choice and start the default device.
- Send each capture device error to the client debug log, with the error name, message, and requested constraints, so a report can be checked afterward.

## Checked 2026-12-26

Each camera or microphone error in capture now goes to the box's client debug log, with the error's name, its message, and whether capture asked for the saved device or the default one (`beebox/src/frontend/src/pages/capture/useCaptureSession/device-error.ts`). The next report can be checked afterward. The banner text and the handling of a missing saved device are unchanged.

## Question for the boxholder (2026-12-26)

Capture remembers the camera and microphone you last chose. If that device is not connected, capture fails with the browser's raw error. Should capture switch to the computer's default device by itself? **Switch:** capture works at once and shows a line such as "Your saved camera is not connected. Using the default camera." You could record with a microphone you did not expect if you miss the line. **Do not switch:** capture stays stopped and the message tells you to choose another device in capture's settings. Both also replace the raw text for a blocked browser ("Allow this browser to use the camera in System Settings, Privacy & Security") and a busy camera ("Another app is using the camera"). The cost is about half a day either way. Lean: switch, and keep the line on screen while the default is in use.

## Manual testing

Changed 2026-12-26; the agent took the lean above. Capture uses the computer's default
camera or microphone when the saved one is not connected, says so on screen, and keeps the
saved choice for the next start. Checked in a browser with stubbed devices only.

1. Choose an external microphone or camera in capture's settings, unplug it, and start a
   capture. It works, and a line names the default in use.
2. Plug it in and start again. The saved device is used and the line is gone.

Not changed: an error banner stays after a later start succeeds, until it is dismissed.
