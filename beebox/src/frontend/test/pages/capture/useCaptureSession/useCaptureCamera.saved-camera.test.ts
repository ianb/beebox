// # The saved camera is not connected
//
// Capture then uses the default camera, says so for as long as it does, and
// keeps the saved choice for the next start
// (issue 2026-11-16-desktop-capture-permission-error-with-permission-granted).

// First, and bare: React DOM must load after the happy-dom window exists.
import { byRole, mount } from "../../../helpers/dom-harness.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createElement as h } from "react";
import { CaptureDeviceNotice } from "../../../../src/components/capture/CaptureScreen/CaptureDeviceNotice.js";
import { loadDevicePrefs, saveDevicePrefs } from "../../../../src/pages/capture/api.js";
import { useCaptureCamera } from "../../../../src/pages/capture/useCaptureSession/useCaptureCamera.js";
import { consoleLines } from "../../../../../../test/helpers/console-lines.js";

const LINE = "Your saved camera is not connected. Using the default camera.";
let deskCamConnected = false;

Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
  getUserMedia: async ({ video }: { video: { deviceId?: { exact: string } } }) => {
    if (video.deviceId !== undefined && !deskCamConnected) throw new DOMException("Requested device not found", "NotFoundError");
    return Object.assign(new MediaStream(), { getTracks: () => [], getVideoTracks: () => [] });
  },
} });
HTMLMediaElement.prototype.play = async () => {};

const noop = (): void => {};
function Camera() {
  const camera = useCaptureCamera({ videoDeviceId: "desk-cam", videoDevices: [], isMobile: false, setError: noop, refreshDevices: noop });
  return h("div", null,
    h("video", { ref: camera.videoRef }),
    h("button", { type: "button", onClick: () => void camera.toggleCamera() }, "Camera"),
    h(CaptureDeviceNotice, { camera: camera.savedCameraMissing, microphone: false }));
}

void test("the line shows while the default camera is on, and not once the saved one is back", async (t) => {
  consoleLines(t, "warn");
  saveDevicePrefs({ videoDeviceId: "desk-cam", audioDeviceId: null });
  const view = await mount(h(Camera));
  t.teardown(() => view.unmount());
  const notice = view.container.querySelector("[role=status]");
  const toggle = async (): Promise<string | null | undefined> => {
    await view.act(() => { byRole(view.container, { role: "button", name: "Camera" }).click(); });
    return notice?.textContent;
  };

  t.check(await toggle(), LINE);
  t.check(loadDevicePrefs(), { videoDeviceId: "desk-cam", audioDeviceId: null });
  t.check(await toggle(), ""); // camera off
  deskCamConnected = true;
  t.check(await toggle(), "");
});
