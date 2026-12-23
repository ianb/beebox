/**
 * Which service labels speakers when the agent asks for it (`bbx chat
 * retranscribe --diarize`): one whose key the box holds, so the option works
 * whichever provider the box is set up with.
 */

import { diarizedVariant, type HqTranscriptionService } from "../../shared/transcription-services.js";
import type { ServiceCapability } from "../model-capabilities.js";

/** Fastest first: `gpt-diarized` takes about half the recording's length. */
const DIARIZING_SERVICES: readonly HqTranscriptionService[] = ["mai-diarized", "voxtral-diarized", "gpt-diarized"];

/**
 * The box's own provider when it is one of the fast two, else the fastest
 * usable service. Null when the box holds no key that reaches one.
 */
export function pickDiarizingService(
  configured: HqTranscriptionService,
  capabilities: Record<HqTranscriptionService, ServiceCapability>,
): HqTranscriptionService | null {
  const own = diarizedVariant(configured);
  const order = own === null || own === "gpt-diarized" ? DIARIZING_SERVICES : [own, ...DIARIZING_SERVICES];
  return order.find((service) => capabilities[service].usable) ?? null;
}
