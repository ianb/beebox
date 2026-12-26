// # Native HQ dictation state
//
// The embedded chat tells the native composer whether the box's HQ service
// labels speakers (contract §4.4a).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { postNativeHqDictationState } from "../../../../src/components/chat/everywhere/InteractiveChat/use-native-bridge.js";
import type { NativeShellWindow } from "../../../../src/components/chat/native-post.js";

// The HQ state channel carries `diarized`: the box's HQ service labels
// speakers, which keeps native's HQ pass on the box instead of on the device.
// `enabled` is always true — every dictated message gets the HQ pass
// (plan:hq-always) — and is still sent for native builds that read it:
void test("The HQ state channel carries diarized:", async (t) => {
  const calls: Array<{ channel: string; payload: string }> = [];
  const shell: NativeShellWindow = {
    beeboxNativePost: (channel, payload) => calls.push({ channel, payload }),
  };
  postNativeHqDictationState({ diarized: false }, shell);
  postNativeHqDictationState({ diarized: true }, shell);
  t.check(calls, [
    {
      channel: "beeboxHqDictationState",
      payload: "{\"enabled\":true,\"diarized\":false}",
    },
    {
      channel: "beeboxHqDictationState",
      payload: "{\"enabled\":true,\"diarized\":true}",
    },
  ]);
});
