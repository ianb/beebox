/**
 * The one-time offer, above the composer, to download Chrome's on-device
 * speech pack (plan:live-text-default, Track 4). It first appears after a
 * dictation segment ends, only on a device with no live-engine choice whose
 * pack could be downloaded, and only if this device never saw it. Once it
 * appears it stays for the page until answered, so a mic that re-arms at
 * once cannot hide it unseen. "Download" only installs the pack: the device
 * keeps no choice, so the default switches to on-device once the pack is in.
 */

import { useEffect } from "react";
import { InlineAction } from "../../../ui/InlineAction";
import { toastError } from "../../../ui/toast-store";
import { browserSpeechLang, installBrowserSpeech, useBrowserSpeechAvailability, useStoredLiveEngine } from "../../../../lib/audio/live-engine";
import {
  markOnDeviceOfferShown,
  onDeviceOfferShownBefore,
  setOnDeviceOfferPhase,
  useOnDeviceOffer,
} from "../../../../lib/audio/on-device-offer";

function download(): void {
  setOnDeviceOfferPhase("downloading");
  void installBrowserSpeech(browserSpeechLang())
    .then((installed) => {
      if (installed) {
        setOnDeviceOfferPhase("ready");
        return;
      }
      toastError("The on-device speech download did not finish");
      setOnDeviceOfferPhase("closed");
    })
    .catch((e: unknown) => {
      toastError("The on-device speech download failed", { cause: e });
      setOnDeviceOfferPhase("closed");
    });
}

function OfferBody({ phase, chose }: { phase: "offer" | "downloading" | "ready"; chose: boolean }) {
  switch (phase) {
    case "offer":
      return (
        <>
          Chrome can make live text on this device instead of using the box&apos;s live service. It downloads about 220 MB once.{"  "}
          <InlineAction material={false} id="bbx-on-device-offer-download" intent="emphatic" onClick={download}>Download</InlineAction>{"  "}
          <InlineAction material={false} id="bbx-on-device-offer-decline" intent="subtle" onClick={() => setOnDeviceOfferPhase("closed")}>No thanks</InlineAction>
        </>
      );
    case "downloading":
      return <>Downloading on-device speech. Live text keeps using the box&apos;s service until it finishes.</>;
    case "ready":
      return (
        <>
          {chose ? "On-device speech is downloaded. Voice settings has your choice." : "On-device live text is ready. Your next dictation uses it."}{"  "}
          <InlineAction material={false} id="bbx-on-device-offer-dismiss" intent="subtle" onClick={() => setOnDeviceOfferPhase("closed")}>dismiss</InlineAction>
        </>
      );
  }
}

export function OnDeviceOffer({ idle }: { idle: boolean }) {
  const { eligible, phase } = useOnDeviceOffer();
  const availability = useBrowserSpeechAvailability();
  const stored = useStoredLiveEngine();

  // A choice made in Voice settings answers an open offer.
  useEffect(() => {
    if (phase === "offer" && stored !== null) setOnDeviceOfferPhase("closed");
  }, [phase, stored]);

  useEffect(() => {
    if (phase !== "hidden" || !eligible || !idle || availability !== "downloadable") return;
    if (stored !== null || onDeviceOfferShownBefore()) {
      setOnDeviceOfferPhase("closed");
      return;
    }
    markOnDeviceOfferShown();
    setOnDeviceOfferPhase("offer");
  }, [phase, eligible, idle, availability, stored]);

  if (phase === "hidden" || phase === "closed") return null;
  return (
    <div role="status" className="px-4 py-2 border-t border-warm-300 bg-warm-50 text-sm text-warm-800">
      <OfferBody phase={phase} chose={stored !== null} />
    </div>
  );
}
