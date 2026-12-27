/**
 * "Wake word" in Voice settings: which phrase starts dictation on this device,
 * or none. Off by default. Not offered in the iOS app, which owns the
 * microphone itself.
 */

import { MenuDivider, MenuItem } from "../../ui/menu-item";
import { toastError } from "../../ui/toast-store";
import { useDeviceSetting, wakeWord } from "../../../lib/device-settings";
import { MenuHeading } from "./MenuHeading";
import { isNativeShell } from "../native-post";

const OPTIONS = [
  { value: "off", label: "Off" },
  { value: "hey_friday", label: "“Hey Friday”" },
  { value: "ok_computer", label: "“OK computer”" },
  { value: "hey_potato", label: "“Hey potato”" },
] as const;

export function WakeWordOptions() {
  const current = useDeviceSetting(wakeWord);
  if (isNativeShell()) return null;
  return (
    <>
      <MenuDivider />
      <MenuHeading>Wake word (this device only)</MenuHeading>
      <div className="px-3 pb-1 text-xs text-warm-700">
        Say the phrase to start dictation. The microphone stays open while a chat is on screen; audio stays on this device until it hears the phrase. It can mishear.
      </div>
      {OPTIONS.map(({ value, label }) => (
        <MenuItem
          key={value}
          id={`bbx-voice-wake-${value}`}
          onClick={() => { if (!wakeWord.set(value)) toastError("This browser would not save the choice"); }}
          keepOpen
        >
          {current === value ? "✓ " : "  "}{label}
        </MenuItem>
      ))}
    </>
  );
}
