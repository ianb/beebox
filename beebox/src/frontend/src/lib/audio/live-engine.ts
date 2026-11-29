/**
 * The per-device choice of live transcription engine
 * (research/browser-live-stt/, plan:live-text-default). Voice settings →
 * While you speak writes it: "This device" stores
 * `localStorage["bbx:live-engine"] = "browser"`, and a box service row stores
 * `"service"`. With no value, a Chrome with the on-device language pack uses
 * it, and any other browser uses the box's streaming service. The box's own
 * setting is box-wide; this one is not.
 */

import { useEffect, useSyncExternalStore } from "react";
import { z } from "zod";

const STORAGE_KEY = "bbx:live-engine";

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** The recognizer options the browser engine always uses: on-device, never the vendor's server. */
function localOptions(lang: string): { langs: string[]; processLocally: true } {
  return { langs: [lang], processLocally: true };
}

const availabilitySchema = z.enum(["unavailable", "downloadable", "downloading", "available"]);
export type BrowserSpeechAvailability = z.infer<typeof availabilitySchema>;

/** The parts of Chrome's SpeechRecognition this engine uses; not in lib.dom. */
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string; message: string }) => void) | null;
  onend: (() => void) | null;
  start: (track: MediaStreamTrack) => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechRecognitionStatics {
  available: (options: { langs: string[]; processLocally: true }) => Promise<string>;
  install: (options: { langs: string[]; processLocally: true }) => Promise<boolean>;
}

type LocalRecognizerCtor = SpeechRecognitionCtor & SpeechRecognitionStatics;

/**
 * The on-device-capable constructor. Requires the `available` static and the
 * `processLocally` member: Safari's `webkitSpeechRecognition` has neither, so
 * it cannot promise audio stays on the device and does not qualify.
 */
function isLocalRecognizer(ctor: unknown): ctor is LocalRecognizerCtor {
  if (typeof ctor !== "function") return false;
  const prototype: unknown = Reflect.get(ctor, "prototype");
  return typeof Reflect.get(ctor, "available") === "function" && typeof prototype === "object" && prototype !== null && "processLocally" in prototype;
}

function localRecognizer(): LocalRecognizerCtor | null {
  const ctor: unknown = Reflect.get(window, "SpeechRecognition");
  return isLocalRecognizer(ctor) ? ctor : null;
}

export function speechRecognitionCtor(): SpeechRecognitionCtor | null {
  return localRecognizer();
}

export function browserSpeechLang(): string {
  return navigator.language || "en-US";
}

/**
 * This page's last availability answer, for the settings check mark and the
 * on-device offer. Every check (including each segment's) updates it.
 */
let availabilityCache: BrowserSpeechAvailability | null = null;
let availabilityRequested = false;
/** A default on-device start failed on this page: the default is the service until reload. */
let onDeviceFailed = false;

export async function browserSpeechAvailability(lang: string): Promise<BrowserSpeechAvailability> {
  availabilityRequested = true;
  const ctor = localRecognizer();
  const availability = ctor === null ? "unavailable" : availabilitySchema.parse(await ctor.available(localOptions(lang)));
  setAvailabilityCache(availability);
  return availability;
}

function setAvailabilityCache(availability: BrowserSpeechAvailability): void {
  if (availabilityCache === availability) return;
  availabilityCache = availability;
  notify();
}

/** Download the language pack (about 220 MB on first use). Needs a user gesture. */
export async function installBrowserSpeech(lang: string): Promise<boolean> {
  const ctor = localRecognizer();
  if (ctor === null) return false;
  const before = availabilityCache;
  setAvailabilityCache("downloading");
  try {
    return await ctor.install(localOptions(lang));
  } finally {
    await browserSpeechAvailability(lang).catch((e: unknown) => {
      console.warn("[realtime-transcription] Cannot recheck on-device speech after the download:", e);
      // Not stuck on "downloading": the row can offer the download again.
      setAvailabilityCache(before === null || before === "downloading" ? "downloadable" : before);
    });
  }
}

/** The engine a segment uses on this device. */
export type LiveEngine = "browser" | "service";
/** This device's explicit choice; `null` means it never chose, so the default applies. */
export type StoredLiveEngine = LiveEngine | null;

export type LiveEngineDecision =
  | { engine: "browser"; chosen: boolean }
  | { engine: "service"; offer: boolean };

/**
 * The engine for this device (plan:live-text-default). An explicit choice
 * wins. With none, an installed language pack means on-device; a pack that
 * could be downloaded means the box's service plus a one-time offer.
 */
export function resolveLiveEngine(opts: {
  stored: StoredLiveEngine;
  availability: BrowserSpeechAvailability | null;
  onDeviceFailed: boolean;
}): LiveEngineDecision {
  if (opts.stored === "browser") return { engine: "browser", chosen: true };
  if (opts.stored === "service") return { engine: "service", offer: false };
  if (opts.onDeviceFailed) return { engine: "service", offer: false };
  if (opts.availability === "available") return { engine: "browser", chosen: false };
  return { engine: "service", offer: opts.availability === "downloadable" };
}

export function storedLiveEngine(): StoredLiveEngine {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "browser" || value === "service" ? value : null;
  } catch (e) {
    console.warn("[realtime-transcription] Cannot read the live engine choice:", e);
    return null;
  }
}

export function onDeviceFailedOnThisPage(): boolean {
  return onDeviceFailed;
}

/** The default on-device engine could not start; use the service for the rest of this page. */
export function markOnDeviceFailed(): void {
  if (onDeviceFailed) return;
  onDeviceFailed = true;
  notify();
}

/** Save this device's choice. False when the browser refuses storage. */
export function setLiveEngine(engine: LiveEngine): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, engine);
  } catch (e) {
    console.warn("[realtime-transcription] Cannot save the live engine choice:", e);
    return false;
  }
  notify();
  return true;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab on this origin changed the choice.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** This page's availability answer; asks the browser once if nothing has yet. */
export function useBrowserSpeechAvailability(): BrowserSpeechAvailability | null {
  const availability = useSyncExternalStore(subscribe, () => availabilityCache);
  useEffect(() => {
    if (availabilityRequested) return;
    void browserSpeechAvailability(browserSpeechLang()).catch((e: unknown) => {
      console.warn("[realtime-transcription] Cannot check on-device speech:", e);
      setAvailabilityCache("unavailable");
    });
  }, []);
  return availability;
}

export function useStoredLiveEngine(): StoredLiveEngine {
  return useSyncExternalStore(subscribe, storedLiveEngine);
}

/** The engine this device uses now: its choice, or the default. */
export function useLiveEngine(): LiveEngine {
  useBrowserSpeechAvailability();
  return useSyncExternalStore(subscribe, () => resolveLiveEngine({ stored: storedLiveEngine(), availability: availabilityCache, onDeviceFailed }).engine);
}
