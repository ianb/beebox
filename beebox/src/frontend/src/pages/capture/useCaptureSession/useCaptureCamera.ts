/**
 * Camera concern for the capture page: owns the CameraCapture instance and
 * the <video> ref, exposes start/toggle/flip/stop, and restarts the stream
 * when the preferred video device changes.
 */

import { useState, useRef, useEffect, useCallback } from "react";
import { CameraCapture } from "../../../lib/camera";
import { withBase } from "../../../api";
import { loadDevicePrefs } from "../api";
import { openSavedOrDefault, reportDeviceError } from "./device-error";

interface CaptureCameraOptions {
  videoDeviceId: string | null;
  videoDevices: MediaDeviceInfo[];
  isMobile: boolean;
  setError: (message: string) => void;
  refreshDevices: () => void;
}

interface CaptureCamera {
  videoRef: React.RefObject<HTMLVideoElement>;
  cameraOn: boolean;
  /** The camera is on, and is the default one because the saved one is not connected. */
  savedCameraMissing: boolean;
  flashing: boolean;
  startCamera: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  flipCamera: () => Promise<void>;
  takePhoto: () => { blob: Promise<Blob | null>; source: string };
  triggerFlash: () => void;
  stopCamera: () => void;
}

export function useCaptureCamera(options: CaptureCameraOptions): CaptureCamera {
  const { videoDeviceId, videoDevices, isMobile, setError, refreshDevices } = options;
  const [cameraOn, setCameraOn] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const [savedMissing, setSavedMissing] = useState(false);
  const cameraRef = useRef(new CameraCapture());
  const mountedRef = useRef(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const shutterAudio = useRef(new Audio(withBase("/earcons/shutter.mp3")));

  const openCamera = useCallback(async (video: HTMLVideoElement, savedId: string | null) => {
    const camera = cameraRef.current;
    const opened = await openSavedOrDefault(savedId, {
      kind: "camera",
      open: (deviceId) => (deviceId === null ? camera.start(video) : camera.startWithDeviceId(video, deviceId)),
    });
    // Left while the camera was opening, for instance at a permission prompt.
    if (!mountedRef.current) camera.stop();
    setSavedMissing(opened.savedMissing);
  }, []);

  useEffect(() => {
    const camera = cameraRef.current;
    mountedRef.current = true;
    return () => { mountedRef.current = false; camera.stop(); };
  }, []);

  // Restart camera when video device pref changes
  useEffect(() => {
    if (!cameraOn || !videoRef.current) return;
    cameraRef.current.stop();
    openCamera(videoRef.current, videoDeviceId).catch((err: unknown) => {
      setError(reportDeviceError("Camera switch failed", { error: err, device: videoDeviceId === null ? "default" : "saved", kind: "camera" }));
      setCameraOn(false);
    });
  }, [videoDeviceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const startCamera = useCallback(async () => {
    const prefs = loadDevicePrefs();
    try {
      if (videoRef.current) {
        await openCamera(videoRef.current, prefs.videoDeviceId);
        setCameraOn(true);
        refreshDevices();
      }
    } catch (err) {
      setError(reportDeviceError("Camera access failed", { error: err, device: prefs.videoDeviceId === null ? "default" : "saved", kind: "camera" }));
    }
  }, [openCamera, refreshDevices, setError]);

  const toggleCamera = useCallback(async () => {
    if (cameraOn) { cameraRef.current.stop(); setCameraOn(false); }
    else { await startCamera(); }
  }, [cameraOn, startCamera]);

  const flipCamera = useCallback(async () => {
    if (!cameraOn) return;
    try {
      if (!isMobile && videoDevices.length > 1) { await cameraRef.current.cycleDevice(videoDevices); }
      else { await cameraRef.current.flip(); }
      if (videoDevices.length > 1) setSavedMissing(false); // now a camera the person chose
    } catch (err) {
      setError(reportDeviceError("Camera flip failed", { error: err, device: "next", kind: "camera" }));
    }
  }, [cameraOn, isMobile, videoDevices, setError]);

  const takePhoto = useCallback(() => cameraRef.current.takePhoto(), []);

  const triggerFlash = useCallback(() => {
    setFlashing(true);
    setTimeout(() => setFlashing(false), 250);
    shutterAudio.current.currentTime = 0;
    shutterAudio.current.play().catch((_e: Error) => { /* autoplay blocked */ });
  }, []);

  const stopCamera = useCallback(() => {
    if (cameraOn) { cameraRef.current.stop(); setCameraOn(false); }
  }, [cameraOn]);

  return { videoRef, cameraOn, savedCameraMissing: cameraOn && savedMissing, flashing, startCamera, toggleCamera, flipCamera, takePhoto, triggerFlash, stopCamera };
}
