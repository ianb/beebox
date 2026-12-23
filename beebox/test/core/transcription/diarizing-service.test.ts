// # Which service `--diarize` uses
//
// `pickDiarizingService` (`src/core/transcription/diarizing-service.ts`) chooses
// by the keys the box holds, so an agent can ask for speaker labels without
// knowing the provider.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { pickDiarizingService } from "../../../src/core/transcription/diarizing-service.js";
import type { ServiceCapability } from "../../../src/core/model-capabilities.js";
import type { HqTranscriptionService } from "../../../src/shared/transcription-services.js";

function holding(...usable: HqTranscriptionService[]): Record<HqTranscriptionService, ServiceCapability> {
  const of = (service: HqTranscriptionService): ServiceCapability => ({ usable: usable.includes(service), needs: [] });
  return {
    "gpt-transcribe": of("gpt-transcribe"),
    "gpt-diarized": of("gpt-diarized"),
    whisper: of("whisper"),
    voxtral: of("voxtral"),
    "voxtral-diarized": of("voxtral-diarized"),
    mai: of("mai"),
    "mai-diarized": of("mai-diarized"),
    gemini: of("gemini"),
  };
}

void test("Any one provider's key is enough, and no key means no service", (t) => {
  t.check(
    [
      pickDiarizingService("gpt-transcribe", holding("gpt-diarized")),
      pickDiarizingService("gpt-transcribe", holding("mai-diarized")),
      pickDiarizingService("gpt-transcribe", holding("voxtral-diarized")),
      pickDiarizingService("gpt-transcribe", holding()),
    ],
    ["gpt-diarized", "mai-diarized", "voxtral-diarized", null],
  );
  t.end();
});

// OpenAI's model takes about half the recording's length, so it goes last even
// on a box whose ordinary service is OpenAI's.
void test("The box's own provider goes first, except OpenAI's slow model", (t) => {
  const all = holding("gpt-diarized", "mai-diarized", "voxtral-diarized");
  t.check(
    (["voxtral", "mai", "gpt-transcribe", "whisper"] as const).map((s) => pickDiarizingService(s, all)),
    ["voxtral-diarized", "mai-diarized", "mai-diarized", "mai-diarized"],
  );
  t.end();
});
