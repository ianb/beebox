import { sendBindingSchema, type SendBinding } from "../../../../../../shared/chat-composer-binding.js";
import {
  createTypedEmission,
  createVoiceEmission,
  type Emission,
  type EmissionFile,
} from "../../../../input/emission";
// Raw relative (not `@shared/…`): loaded outside Vite by the tap/tsx test
// runner (root tsconfig, no @shared resolution) — see OUTSIDE_VITE_SHARED_RAW.
import { isRecord } from "../../../../../../shared/is-record.js";
import type { ChatImageAttachment } from "../../../../api-chat";
import type { SelectionItem } from "../../../../lib/selection/serialize";
import { nonBlankString } from "../../../../../../shared/optional-string.js";
import { figurePointSchema } from "../../../../../../shared/figure-point.js";

export interface NativeEmissionV2 {
  version: 2;
  id: string;
  origin: "typed" | "voice";
  text: string;
  diarized: boolean;
  hqText?: boolean;
  hqService?: string;
  /** Still legal on the wire (contract §4.4a); every non-`hqText` voice emission is live text either way. */
  hqFallback?: boolean;
  images: ChatImageAttachment[];
  files: Array<Required<EmissionFile>>;
  selections: Array<Required<Pick<SelectionItem, "id" | "ref" | "text" | "position" | "anchor" | "spokenWords">> & Pick<SelectionItem, "figure">>;
}

export type NativeEmissionParseResult =
  | { ok: true; emission: Emission; binding?: SendBinding; bindingRevision?: number }
  | { ok: false; emissionId: string | null; reason: string };

export function nativeEmissionFromDetail(detail: unknown): Emission | null {
  const result = parseNativeEmissionDetail(detail);
  return result.ok ? result.emission : null;
}

export function parseNativeEmissionDetail(detail: unknown): NativeEmissionParseResult {
  if (!isRecord(detail)) {
    return { ok: false, emissionId: null, reason: "Invalid native message" };
  }
  if ("version" in detail) {
    if (detail.version === 3) {
      const binding = sendBindingSchema.safeParse(detail.binding);
      if (!binding.success || !Number.isSafeInteger(detail.bindingRevision) || Number(detail.bindingRevision) < 0) {
        return reject(detail, "Invalid native emission V3 binding");
      }
      const content = parseV2(detail);
      return content.ok ? { ...content, binding: binding.data, bindingRevision: Number(detail.bindingRevision) } : content;
    }
    if (detail.version !== 2) {
      return reject(detail, `Unsupported native emission version: ${String(detail.version)}`);
    }
    return parseV2(detail);
  }
  const emission = parseLegacy(detail);
  return emission === null
    ? reject(detail, "Invalid native message")
    : { ok: true, emission };
}

function parseV2(candidate: Record<string, unknown>): NativeEmissionParseResult {
  const id = nonBlankString(candidate.id);
  if (id === null) return reject(candidate, "Invalid native emission V2: id must be a non-empty string");
  if (candidate.origin !== "typed" && candidate.origin !== "voice") {
    return reject(candidate, "Invalid native emission V2: origin must be typed or voice");
  }
  if (typeof candidate.text !== "string" || typeof candidate.diarized !== "boolean") {
    return reject(candidate, "Invalid native emission V2: text and diarized are required");
  }
  if ((candidate.hqText !== undefined && typeof candidate.hqText !== "boolean")
    || (candidate.hqFallback !== undefined && typeof candidate.hqFallback !== "boolean")
    || (candidate.hqService !== undefined && typeof candidate.hqService !== "string")) {
    return reject(candidate, "Invalid native emission V2: malformed HQ provenance");
  }
  if (candidate.hqText === true && candidate.hqFallback === true) {
    return reject(candidate, "Invalid native emission V2: HQ success and fallback are mutually exclusive");
  }
  const images = parseV2Array(candidate.images, parseNativeImage);
  const files = parseV2Array(candidate.files, parseNativeFile);
  const selections = parseV2Array(candidate.selections, parseNativeSelection);
  if (images === null || files === null || selections === null) {
    return reject(candidate, "Invalid native emission V2: malformed image, file, or selection");
  }
  const text = candidate.text.trim();
  if (text === "" && images.length === 0 && files.length === 0 && selections.length === 0) {
    return reject(candidate, "Invalid native emission V2: message has no content");
  }
  const common = { text, images, files, selections };
  const emission = candidate.origin === "voice"
    ? createVoiceEmission({
      ...common,
      diarized: candidate.diarized,
      hqText: candidate.hqText === true ? true : undefined,
      hqService: candidate.hqText === true ? candidate.hqService : undefined,
    })
    : createTypedEmission(common);
  return { ok: true, emission: { ...emission, id } };
}

function parseLegacy(candidate: Record<string, unknown>): Emission | null {
  const text = typeof candidate.text === "string" ? candidate.text.trim() : "";
  const images = parseLegacyNativeImages(candidate.images);
  if (!text && images.length === 0) return null;
  const origin = candidate.origin === "voice" ? "voice" : "typed";
  if (origin === "voice") {
    const emission = createVoiceEmission({
      text,
      images,
      files: [],
      selections: [],
      diarized: candidate.diarized === true,
    });
    return withNativeId(emission, candidate.id);
  }
  const emission = createTypedEmission({
    text,
    images,
    files: [],
    selections: [],
  });
  return withNativeId(emission, candidate.id);
}

function reject(candidate: Record<string, unknown>, reason: string): NativeEmissionParseResult {
  return { ok: false, emissionId: nonBlankString(candidate.id), reason };
}

function withNativeId(emission: Emission, value: unknown): Emission {
  const id = nonBlankString(value);
  if (id === null) return emission;
  return { ...emission, id };
}

function parseLegacyNativeImages(value: unknown): ChatImageAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => parseNativeImage(item) ?? []);
}

function parseV2Array<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const parsed: T[] = [];
  for (const item of value) {
    const result = parse(item);
    if (result === null) return null;
    parsed.push(result);
  }
  return parsed;
}

function parseNativeImage(value: unknown): ChatImageAttachment | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "number"
    || typeof value.mimeType !== "string"
    || typeof value.dataBase64 !== "string"
    // `path`: the uploaded original's box path (contract §4.1). Optional — an
    // older build never sends it — but when present it must be a string.
    || (value.path !== undefined && typeof value.path !== "string")
  ) {
    return null;
  }
  return {
    id: value.id,
    mimeType: value.mimeType,
    dataBase64: value.dataBase64,
    ...(value.path === undefined ? {} : { path: value.path }),
  };
}

function parseNativeFile(value: unknown): Required<EmissionFile> | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "number"
    || typeof value.path !== "string"
    || typeof value.originalName !== "string"
    || typeof value.size !== "number"
    || !Number.isFinite(value.size)
    || value.size < 0
    || typeof value.mimetype !== "string"
  ) {
    return null;
  }
  return {
    id: value.id,
    path: value.path,
    originalName: value.originalName,
    size: value.size,
    mimetype: value.mimetype,
  };
}

function parseNativeSelection(value: unknown): NativeEmissionV2["selections"][number] | null {
  if (!isRecord(value)) return null;
  const figure = value.figure === undefined || value.figure === null ? undefined : figurePointSchema.safeParse(value.figure);
  if (figure?.success === false) return null;
  if (
    typeof value.id !== "number"
    // Swift's synthesized encoder omits a nil Optional, so `ref` (null for
    // chat-transcript text), `anchor` and `spokenWords` (null for a typed
    // selection) may each be absent or null. Both normalize to null.
    || (value.ref !== undefined && value.ref !== null && typeof value.ref !== "string")
    || typeof value.text !== "string"
    || typeof value.position !== "string"
    || (value.anchor !== undefined && value.anchor !== null && typeof value.anchor !== "string")
    || (value.spokenWords !== undefined && value.spokenWords !== null && typeof value.spokenWords !== "number")
  ) {
    return null;
  }
  return {
    id: value.id,
    ref: typeof value.ref === "string" ? value.ref : null,
    text: value.text,
    position: value.position,
    anchor: typeof value.anchor === "string" ? value.anchor : null,
    spokenWords: typeof value.spokenWords === "number" ? value.spokenWords : null,
    ...(figure === undefined ? {} : { figure: figure.data }),
  };
}
