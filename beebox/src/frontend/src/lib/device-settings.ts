/**
 * A setting of this browser on this device: one value from a closed list, kept
 * in `localStorage`. It is not a box setting and not an account setting, so
 * the kitchen screen and a laptop on the same account can differ.
 *
 * Storage can be absent or throw (private mode, blocked site data). Then the
 * setting reads as its initial value and `set` returns false, so a control can
 * say that the choice was not kept.
 *
 * A setting with a `urlParam` can also be set by an address, such as the one a
 * kiosk opens; {@link DeviceSetting.adoptFromSearch} reads it and the browser
 * remembers it. Give a parameter only to a setting that any link may change.
 */

import { useSyncExternalStore } from "react";
import type { WakePhrase } from "./audio/wake-word/phrases";

type SettingStorage = Pick<Storage, "getItem" | "setItem">;

interface DeviceSettingOptions<V extends string> {
  key: string;
  values: readonly V[];
  initial: NoInfer<V>;
  urlParam?: string;
  /** Tests pass a fake; naming `localStorage` can itself throw, hence a getter. */
  storage?: () => SettingStorage;
}

export interface DeviceSetting<V extends string> {
  get: () => V;
  /** False when the browser refused to store the value; the setting is then unchanged. */
  set: (value: V) => boolean;
  subscribe: (listener: () => void) => () => void;
  /** Store the value a page address carries, if it carries a known one. */
  adoptFromSearch: (search: string) => void;
}

export function createDeviceSetting<const V extends string>(options: DeviceSettingOptions<V>): DeviceSetting<V> {
  const { key, values, initial, urlParam } = options;
  const storage = options.storage ?? (() => localStorage);
  const listeners = new Set<() => void>();
  const known = (raw: string | null): V | undefined => values.find((value) => value === raw);

  const get = (): V => {
    try {
      return known(storage().getItem(key)) ?? initial;
    } catch (_e) {
      return initial;
    }
  };

  const set = (value: V): boolean => {
    try {
      storage().setItem(key, value);
    } catch (_e) {
      return false;
    }
    for (const listener of listeners) listener();
    return true;
  };

  return {
    get,
    set,
    subscribe: (listener) => {
      listeners.add(listener);
      // Another tab of this browser changed it. `key` is null when storage was cleared.
      const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) listener();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
    adoptFromSearch: (search) => {
      if (urlParam === undefined) return;
      const value = known(new URLSearchParams(search).get(urlParam));
      if (value !== undefined) set(value);
    },
  };
}

export function useDeviceSetting<V extends string>(setting: DeviceSetting<V>): V {
  return useSyncExternalStore(setting.subscribe, setting.get);
}

/**
 * Whether the message box takes focus by itself on this device. On by default.
 * A touch screen with an on-screen keyboard turns it off, because each focus
 * opens the keyboard with nobody there. It has no visible control: a page
 * address sets it (`?composerAutofocus=off`), and box-docs tells the agent so.
 *
 * It does not affect a focus that follows a person's action.
 */
export const composerAutofocus = createDeviceSetting({
  key: "bbx:composer-autofocus",
  values: ["on", "off"],
  initial: "on",
  urlParam: "composerAutofocus",
});

/**
 * The phrase that starts dictation on this device, or `off`. Off by default,
 * and then nothing of the feature loads. It has no `urlParam`: a link must not
 * be able to open a microphone.
 */
export const wakeWord = createDeviceSetting<"off" | WakePhrase>({
  key: "bbx:wake-word",
  values: ["off", "hey_friday", "ok_computer", "hey_potato"],
  initial: "off",
});
