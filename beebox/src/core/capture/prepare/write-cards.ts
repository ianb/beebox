/**
 * Capture card writing — turn a staged session's uploaded media into a
 * capture-session card plus its child audio/image/file cards, in an arbitrary
 * destination directory (a chat area's `tmp-capture/` for the preparation
 * worker; `bbx scan-import` writes the same card shape into the inbox via its
 * own path).
 *
 * Originated in the retired `webapp/routes/capture-finalize.ts`; the
 * preparation worker (prepare.ts) is now the only consumer. Media bytes are
 * gitignored assets
 * held by git-annex, so we write the media and stage it alongside the card —
 * git records a pointer, the annex holds the bytes.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createAudioTemplate } from "../../../schemas/audio.js";
import { createImageTemplate, type ImageChannel } from "../../../schemas/image/schema.js";
import { createFileTemplate } from "../../../schemas/file.js";
import { createCaptureSessionTemplate } from "../../../schemas/capture-session.js";
import { concatSegmentChunks } from "./audio-concat.js";
import type { StagingSession, StagingSegment, StagingPhoto, StagingFile } from "../staging-store/core.js";
import { M4ASegmentFileCountError } from "../audio-format.js";
import { CardIOError, parseCardText, serializeCardText } from "../../card-io.js";
import { createCardSchemaMap } from "../../../schemas.js";
import { withCardLock } from "../../../lib/card-lock.js";
import { normalizeIncomingImage } from "../../../lib/heic/intake.js";

/**
 * A photo's extension, from its bytes: the browser's camera encodes WebP when
 * it can, and a gallery pick arrives as whatever the phone stored. Anything
 * unrecognized keeps the historical `.jpg`.
 */
function photoExtension(bytes: Buffer): ".png" | ".webp" | ".jpg" {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return ".webp";
  return ".jpg";
}

/**
 * Accumulates the media + cards written for one session, tracking which paths
 * need git staging and the per-type card refs that the session card links to.
 */
export class SessionBuilder {
  readonly filesToStage: string[] = [];
  readonly audioRefs: string[] = [];
  readonly imageRefs: string[] = [];
  readonly fileRefs: string[] = [];
  /** Absolute paths of every child card written — for validation before commit. */
  readonly childCardPaths: string[] = [];

  private readonly boxRoot: string;
  private readonly sessionAttachRelDir: string;
  private readonly sessionAttachAbsDir: string;

  constructor(opts: { boxRoot: string; sessionAttachRelDir: string; sessionAttachAbsDir: string }) {
    this.boxRoot = opts.boxRoot;
    this.sessionAttachRelDir = opts.sessionAttachRelDir;
    this.sessionAttachAbsDir = opts.sessionAttachAbsDir;
  }

  /**
   * Each child card (audio/image/file) gets its own attach scope holding the
   * bound media. The media bytes are gitignored assets tracked by a
   * git-annex — so we write the media and stage it with the card; the annex
   * filter turns the staged content into a pointer.
   */
  async writeChildCard(opts: {
    childBasename: string;
    cardType: string;
    mediaFilename: string;
    mediaContent: Buffer;
    cardContent: string;
  }): Promise<void> {
    const childAttachRel = `${this.sessionAttachRelDir}/${opts.childBasename}.attach`;
    const childAttachAbs = path.join(this.boxRoot, childAttachRel);
    await fs.mkdir(childAttachAbs, { recursive: true });
    const mediaAbsPath = path.join(childAttachAbs, opts.mediaFilename);
    await fs.writeFile(mediaAbsPath, opts.mediaContent);

    // Stage the bytes. git-annex claims them through `annex.largefiles`, so
    // what git records is a pointer and the annex holds the content.
    this.filesToStage.push(`${childAttachRel}/${opts.mediaFilename}`);

    const cardFilename = `${opts.childBasename}.${opts.cardType}.card`;
    const cardAbsPath = path.join(this.sessionAttachAbsDir, cardFilename);
    await fs.writeFile(cardAbsPath, opts.cardContent);
    this.filesToStage.push(`${this.sessionAttachRelDir}/${cardFilename}`);
    this.childCardPaths.push(cardAbsPath);
  }
}

/**
 * Write one audio card per recording segment. Chunks are concatenated *within*
 * a segment only (`concatSegments` — only the first chunk of a recording has
 * the WebM/EBML header). Cards are numbered `audio-001`, `audio-002`, … and
 * each card's `filename.via.at` is its segment's `startedAt`.
 */
export async function writeAudioCards(opts: {
  builder: SessionBuilder;
  sessionDir: string;
  segments: StagingSegment[];
}): Promise<void> {
  const { builder, sessionDir, segments } = opts;

  for (const [i, segment] of segments.entries()) {
    const chunks = await Promise.all(
      segment.chunks.map((chunkFilename) => fs.readFile(path.join(sessionDir, chunkFilename))),
    );
    if (chunks.length === 0) continue;
    if (segment.format === "m4a-aac" && chunks.length !== 1) {
      throw new M4ASegmentFileCountError();
    }
    const audioBasename = `audio-${String(i + 1).padStart(3, "0")}`;
    const extension = segment.format === "m4a-aac" ? "m4a" : "webm";
    const mediaFilename = `${audioBasename}.${extension}`;
    const cardContent = createAudioTemplate({
      via: { channel: "microphone", at: segment.startedAt },
      filename: mediaFilename,
    });
    await builder.writeChildCard({
      childBasename: audioBasename,
      cardType: "audio",
      mediaFilename,
      mediaContent: concatSegmentChunks(chunks),
      cardContent,
    });
    builder.audioRefs.push(`${audioBasename}.audio.card`);
  }
}

/** Create image cards + copy media files. */
async function writeImageCards(opts: {
  builder: SessionBuilder;
  sessionDir: string;
  photos: StagingPhoto[];
}): Promise<void> {
  const { builder, sessionDir, photos } = opts;
  for (const [i, photo] of photos.entries()) {
    const idx = String(i + 1).padStart(3, "0");
    const photoBasename = `photo-${idx}`;
    // The bytes name the file: a HEIC becomes WebP (plan:heic-intake-conversion).
    const staged = await fs.readFile(path.join(sessionDir, photo.filename));
    const image = await normalizeIncomingImage({ name: photoBasename, bytes: staged });
    const mediaContent = image.bytes;
    const mediaFilename = image.outcome === "unchanged" ? `${photoBasename}${photoExtension(mediaContent)}` : image.name;

    const channel: ImageChannel =
      photo.source === "camera-environment"
        ? "camera-environment"
        : photo.source === "gallery"
          ? "gallery"
          : "camera-user";

    const cardContent = createImageTemplate({
      via: { channel, at: photo.capturedAt },
      filename: mediaFilename,
    });

    await builder.writeChildCard({
      childBasename: photoBasename,
      cardType: "image",
      mediaFilename,
      mediaContent,
      cardContent,
    });
    builder.imageRefs.push(`${photoBasename}.image.card`);
  }
}

/** Copy uploaded files + create file cards. */
async function writeFileCards(opts: {
  builder: SessionBuilder;
  sessionDir: string;
  files: StagingFile[];
}): Promise<void> {
  const { builder, sessionDir, files } = opts;
  for (const file of files) {
    // Stored as client-provided (file-NNN-<sanitized>.ext), except that a HEIC becomes WebP.
    const stored = await normalizeIncomingImage({ name: file.filename, bytes: await fs.readFile(path.join(sessionDir, file.filename)) });
    const mediaFilename = stored.name;
    const baseWithoutExt = mediaFilename.replace(/\.[^./]+$/, "");
    const mediaContent = stored.bytes;

    const cardContent = createFileTemplate({
      via: { channel: "disk", at: file.uploadedAt },
      filename: mediaFilename,
      originalName: file.originalName,
      mimeType: stored.mimeType ?? file.mimeType,
    });

    await builder.writeChildCard({
      childBasename: baseWithoutExt,
      cardType: "file",
      mediaFilename,
      mediaContent,
      cardContent,
    });
    builder.fileRefs.push(`${baseWithoutExt}.file.card`);
  }
}

/** Build the deterministic `capture-YYYYMMDDTHHMM-shortId` basename. */
export function sessionBasenameFor(opts: { actualStartedAt: string; id: string }): string {
  const startDate = new Date(opts.actualStartedAt);
  const datePart = startDate.toISOString().slice(0, 16).replace(/[:-]/g, "").replace("T", "T");
  const formattedDate = `${datePart.slice(0, 8)}T${datePart.slice(9, 13)}`;
  const shortId = opts.id.slice(0, 8);
  return `capture-${formattedDate}-${shortId}`;
}

/** All media timestamps in the session (segment starts, photo/file times). */
export function collectTimestamps(session: StagingSession): string[] {
  return [
    ...session.segments.map((s) => s.startedAt),
    ...session.photos.map((p) => p.capturedAt),
    ...session.files.map((f) => f.uploadedAt),
  ];
}

export interface WrittenCaptureDocument {
  /** Box-relative path of the capture-session card. */
  sessionCardRelPath: string;
  /** Absolute path of the capture-session card. */
  sessionCardAbsPath: string;
  /** Box-relative attach-scope dir of the capture session. */
  sessionAttachRelDir: string;
  /** Absolute paths of the capture card + every child card (for validation). */
  cardPaths: string[];
  basename: string;
  imageCount: number;
  audioCount: number;
  fileCount: number;
}

/**
 * Write the full capture document (capture-session card + child audio/image/
 * file cards) into `destRelDir` (box-relative). The transcript body is left
 * empty — the preparation worker fills it after transcription. Media bytes are
 * written and collected for staging alongside their cards.
 */
export async function writeCaptureDocument(opts: {
  boxRoot: string;
  session: StagingSession;
  sessionDir: string;
  destRelDir: string;
  basename: string;
  actualStartedAt: string;
  endedAt: string;
  /** Sweep-sealed capture — writes `partial: true` frontmatter. */
  partial?: boolean;
}): Promise<WrittenCaptureDocument> {
  const { boxRoot, session, sessionDir, destRelDir, basename, actualStartedAt, endedAt, partial } = opts;

  const sessionAttachRelDir = `${destRelDir}/${basename}.attach`;
  const sessionAttachAbsDir = path.join(boxRoot, sessionAttachRelDir);
  const destAbsDir = path.join(boxRoot, destRelDir);
  await fs.mkdir(sessionAttachAbsDir, { recursive: true });

  const builder = new SessionBuilder({ boxRoot, sessionAttachRelDir, sessionAttachAbsDir });
  await writeAudioCards({ builder, sessionDir, segments: session.segments });
  await writeImageCards({ builder, sessionDir, photos: session.photos });
  await writeFileCards({ builder, sessionDir, files: session.files });

  const sessionCardFilename = `${basename}.capture-session.card`;
  const sessionCardContent = createCaptureSessionTemplate({
    sessionId: session.id,
    startedAt: actualStartedAt,
    endedAt,
    imageRefs: builder.imageRefs,
    audioRefs: builder.audioRefs,
    fileRefs: builder.fileRefs,
    partial: partial === true,
  });
  const sessionCardAbsPath = path.join(destAbsDir, sessionCardFilename);
  await fs.writeFile(sessionCardAbsPath, sessionCardContent);

  return {
    sessionCardRelPath: `${destRelDir}/${sessionCardFilename}`,
    sessionCardAbsPath,
    sessionAttachRelDir,
    cardPaths: [sessionCardAbsPath, ...builder.childCardPaths],
    basename,
    imageCount: builder.imageRefs.length,
    audioCount: builder.audioRefs.length,
    fileCount: builder.fileRefs.length,
  };
}

/**
 * Write (or clear) the capture-session card's `transcription-failed` flag to
 * match this run's outcome. The schema declares the field optional, so it is
 * present only while it is true — a re-fire whose transcription succeeded
 * removes a stale flag. Idempotent: an already-matching card is not rewritten.
 */
export async function recordTranscriptionOutcome(opts: {
  sessionCardAbsPath: string;
  transcriptionFailed: boolean;
}): Promise<void> {
  const { sessionCardAbsPath, transcriptionFailed } = opts;
  await withCardLock(sessionCardAbsPath, async () => {
    const content = await fs.readFile(sessionCardAbsPath, "utf-8");
    let parsed;
    try {
      parsed = parseCardText(content, { source: sessionCardAbsPath, schemas: await createCardSchemaMap() });
    } catch (e) {
      // An unparseable card (a resume over a corrupt/pre-seeded one) is step
      // e's job to report and dead-end; a diagnostic flag must not pre-empt
      // that with a raw throw.
      if (!(e instanceof CardIOError)) throw e;
      console.warn(`[capture] Could not record the transcription outcome on ${sessionCardAbsPath}:`, e);
      return;
    }
    if ((parsed.fields["transcription-failed"] === true) === transcriptionFailed) return;
    if (transcriptionFailed) parsed.fields["transcription-failed"] = true;
    else delete parsed.fields["transcription-failed"];
    await fs.writeFile(sessionCardAbsPath, serializeCardText({ schema: parsed.schema, fields: parsed.fields }));
  });
}
