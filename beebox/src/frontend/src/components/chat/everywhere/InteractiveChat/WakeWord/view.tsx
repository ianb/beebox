/**
 * The wake word, when it is on for this device. Off (the default) renders
 * nothing and loads nothing: the listener, its worker, the runtime and the
 * models are all behind this one lazy import.
 */

import { useDeviceSetting, wakeWord } from "../../../../../lib/device-settings";
import { lazyOverlay } from "../../../../../lib/lazy-component";
import type { WakeWordLineProps } from "./WakeWordLine";

const LazyWakeWordLine = lazyOverlay(() => import("./WakeWordLine"), (m) => m.WakeWordLine);

export function WakeWord(props: Omit<WakeWordLineProps, "phrase">) {
  const phrase = useDeviceSetting(wakeWord);
  if (phrase === "off") return null;
  return <LazyWakeWordLine phrase={phrase} {...props} />;
}
