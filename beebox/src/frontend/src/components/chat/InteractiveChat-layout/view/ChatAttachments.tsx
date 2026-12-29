/**
 * Attachment panel for the chat composer.
 *
 * Displays thumbnails of images pasted/dropped into the chat input. Each
 * thumbnail references a numeric id that appears as `[imageN]` in the
 * textarea; clicking a thumbnail opens it in a lightbox, the trash button
 * removes the attachment and strips its `[imageN]` token from the text.
 * The image's original file uploads silently alongside (`ImageItem.original`);
 * nothing here shows it — the user attached one image, and sees one.
 *
 * A picture that went up as a file (one past the inline limit) is a tile in
 * the same strip, tagged with its `[file#N]` token.
 *
 * The parallel `FileAttachmentPanel` shows the other uploaded files, which
 * the composer references via `[file#N]` tokens.
 */

import { Image } from "../../../ui/Image/view";
import { CloseButton } from "../../../ui/CloseButton";
import { useLightbox } from "../../../LightboxProvider";
import { humanBytes } from "@shared/human-bytes";
import { timeLeftLabel } from "../../../../lib/time-left";
import { uploadedPath, type ImageItem, type FileItem } from "../../../../input/emission-store";
import { isImagePath } from "../../../../lib/binary-files";
import { useBoxSlug } from "../../../../lib/box-slug";
import { apiFileUrl } from "../../../../lib/view-url";
import { Spinner } from "../../../ui/Spinner";
import { InlineAction } from "../../../ui/InlineAction";
import { ComposerStrip, TokenTag } from "./ComposerStrip";

/**
 * UI-side attachment record (pairs ChatImageAttachment payload with preview
 * metadata). Defined in `input/emission-store.ts` (the ONE emission-draft
 * store, chunk 2 of plan:input-extraction); re-exported here under
 * its historical name so this component's own prop types read naturally.
 */
export type AttachmentItem = ImageItem;

/**
 * Whether an uploaded file shows as a picture tile beside the inline images.
 * A photo past the inline limit travels as a file (`file-routing.ts`); that is
 * a difference in transport, and the person attached a picture either way. A
 * failed upload stays a chip, which has room for the reason and a retry.
 */
export function showsAsImageTile(file: FileItem): boolean {
  if (!file.mimetype.startsWith("image/") || file.state.status === "failed") return false;
  // A format the browser cannot draw (a HEIC the box kept) stays a chip.
  return file.state.status === "uploading" || isImagePath(file.state.path);
}

interface Tile {
  key: string;
  /** The `data-bbx-source` value: the one this item's chip would carry. */
  source: string;
  /** The token's text without brackets: `image#1`, `file#2`. */
  token: string;
  /** What the corner tag shows. */
  tag: string;
  /** Absent while the bytes are still on their way to the box. */
  src: string | undefined;
  title: string;
  onRemove: () => void;
}

export function AttachmentPanel({
  attachments,
  imageFiles,
  pendingCount,
  onRemove,
  onRemoveFile,
}: {
  attachments: AttachmentItem[];
  /** Uploaded files that are pictures ({@link showsAsImageTile}), shown as tiles after the inline images. */
  imageFiles: FileItem[];
  /** Images pasted/dropped but still encoding — shown as placeholder tiles. */
  pendingCount: number;
  onRemove: (id: number) => void;
  onRemoveFile: (id: number) => void;
}) {
  const lightbox = useLightbox();
  const boxSlug = useBoxSlug();

  if (attachments.length === 0 && imageFiles.length === 0 && pendingCount === 0) return null;

  const tiles: Tile[] = [
    ...attachments.map((a) => ({
      key: `image-${String(a.id)}`,
      source: `attachment-${String(a.id)}`,
      token: `image#${String(a.id)}`,
      tag: String(a.id),
      src: a.objectUrl,
      title: `image#${String(a.id)} · ${humanBytes(a.byteLength)} · click to zoom`,
      onRemove: () => { onRemove(a.id); },
    })),
    ...imageFiles.map((f) => {
      const path = uploadedPath(f);
      return {
        key: `file-${String(f.id)}`,
        source: `file-attachment-${String(f.id)}`,
        token: `file#${String(f.id)}`,
        // The inline images and the files count separately, so the tag says which.
        tag: `file#${String(f.id)}`,
        src: path !== null && boxSlug !== undefined ? apiFileUrl(boxSlug, path) : undefined,
        title: `file#${String(f.id)} · ${f.originalName} · ${humanBytes(f.size)}${path === null ? " · uploading…" : " · click to zoom"}`,
        onRemove: () => { onRemoveFile(f.id); },
      };
    }),
  ];

  const openAt = (key: string) => {
    const shown = tiles.flatMap((tile) => (tile.src === undefined ? [] : [{ key: tile.key, src: tile.src, alt: tile.token }]));
    const index = shown.findIndex((tile) => tile.key === key);
    if (index !== -1) lightbox.openList(shown.map(({ src, alt }) => ({ src, alt })), index);
  };

  return (
    <ComposerStrip>
      {tiles.map((tile) => (
        <ThumbTile key={tile.key} tile={tile} onClick={() => { openAt(tile.key); }} />
      ))}
      {Array.from({ length: pendingCount }, (_unused, i) => (
        <PendingThumb key={`pending-${i}`} label="Processing image" />
      ))}
    </ComposerStrip>
  );
}

/** Placeholder tile for an image that is still encoding, or still on its way to the box. */
function PendingThumb({ label }: { label: string }) {
  return (
    <div
      className="w-16 h-16 rounded border border-warm-300 bg-warm-200 text-warm-600 flex items-center justify-center"
      role="status"
      title={`${label}…`}
      aria-label={label}
    >
      <Spinner size="md" />
    </div>
  );
}

function ThumbTile({ tile, onClick }: { tile: Tile; onClick: () => void }) {
  const handleRemove = tile.onRemove;
  return (
    <div className="relative group" data-bbx-source={tile.source}>
      {tile.src === undefined ? <PendingThumb label={`Uploading ${tile.token}`} /> : (
        <button
          type="button"
          onClick={onClick}
          className="block rounded bg-warm-200 overflow-hidden hover:ring-2 hover:ring-accent focus:outline-none focus:ring-2 focus:ring-accent"
          title={tile.title}
        >
          <Image src={tile.src} alt={tile.token} size="thumb" bordered />
        </button>
      )}
      <TokenTag corner>{tile.tag}</TokenTag>
      <CloseButton variant="bubble" label="Remove attachment" onClick={handleRemove} className="absolute -top-2 -right-2" />
    </div>
  );
}

/**
 * UI-side record for a chat file attachment (token id, saved path, and the
 * metadata needed to render the chip). Defined in `input/emission-store.ts`;
 * re-exported under its historical name.
 */
export type FileAttachmentItem = FileItem;

export function FileAttachmentPanel({
  attachments,
  onRemove,
  onRetry,
}: {
  attachments: FileAttachmentItem[];
  onRemove: (id: number) => void;
  /** Re-run a failed upload. The chip offers this under the reason. */
  onRetry: (id: number) => void;
}) {
  if (attachments.length === 0) return null;

  return (
    <ComposerStrip>
      {attachments.map((att) => (
        <FileChip
          key={att.id}
          attachment={att}
          onRemove={() => onRemove(att.id)}
          onRetry={() => onRetry(att.id)}
        />
      ))}
    </ComposerStrip>
  );
}

function uploadingLabel(sizeLabel: string, state: Extract<FileItem["state"], { status: "uploading" }>): string {
  if (state.waiting === true) return "Waiting for the connection";
  // Known only for an upload that has run for a while, which is when it matters.
  if (state.secondsLeft === undefined) return `${sizeLabel} · uploading…`;
  return `${sizeLabel} · ${String(Math.floor(state.progress * 100))}%, ${timeLeftLabel(state.secondsLeft)}`;
}

/**
 * One file attachment, showing where it is in its trip to the box: a progress
 * bar while it uploads, its size once it lands, and if it doesn't, the reason,
 * with a retry when that could help. The token is already in the text by the time this renders, so the
 * chip is the only place the user can see that the bytes haven't arrived yet.
 */
function FileChip({
  attachment,
  onRemove,
  onRetry,
}: {
  attachment: FileAttachmentItem;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const { state } = attachment;
  const sizeLabel = humanBytes(attachment.size);
  const statusLabel = state.status === "uploaded"
    ? sizeLabel
    : state.status === "failed" ? state.message : uploadingLabel(sizeLabel, state);
  return (
    <div
      className={`relative group flex items-center gap-2 pl-2 pr-7 py-1.5 rounded border max-w-xs ${
        state.status === "failed" ? "bg-danger-muted border-danger" : "bg-warm-200 border-warm-300"
      }`}
      data-bbx-source={`file-attachment-${attachment.id}`}
      data-bbx-upload-state={state.status}
      title={`file#${String(attachment.id)} · ${attachment.originalName} · ${statusLabel}`}
    >
      <TokenTag>{attachment.id}</TokenTag>
      <svg className="w-4 h-4 text-warm-600 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
      <div className="flex flex-col min-w-0 leading-tight">
        <span className="truncate text-xs font-medium text-warm-800">
          {attachment.originalName}
        </span>
        <span
          className={`text-[0.625rem] ${state.status === "failed" ? "text-danger" : "text-warm-700"}`}
          role={state.status === "failed" ? "status" : undefined}
        >
          {statusLabel}
        </span>
        {state.status === "failed" && state.final !== true ? (
          <InlineAction intent="danger" onClick={onRetry} label={`Retry uploading ${attachment.originalName}`} className="mt-0.5 self-start text-[0.625rem]">
            Retry
          </InlineAction>
        ) : null}
        {state.status === "uploading" ? (
          // No `value` until the first progress event reports a total: a
          // `<progress>` without one is indeterminate, so it reads as
          // "starting" rather than "0%".
          <progress
            className="mt-1 h-0.5 w-full appearance-none overflow-hidden rounded border-0 bg-warm-300 [&::-webkit-progress-bar]:bg-warm-300 [&::-webkit-progress-value]:bg-accent [&::-moz-progress-bar]:bg-accent"
            aria-label={`Uploading ${attachment.originalName}`}
            max={100}
            value={state.progress > 0 ? Math.max(4, Math.round(state.progress * 100)) : undefined}
          />
        ) : null}
      </div>
      <CloseButton variant="bubble" label="Remove attachment" onClick={onRemove} className="absolute -top-2 -right-2" />
    </div>
  );
}
