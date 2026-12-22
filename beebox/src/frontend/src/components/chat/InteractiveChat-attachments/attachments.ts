/**
 * Composer attachment bindings for InteractiveChat: files picked, pasted,
 * dropped or captured into the composer. Everything lands in the message being
 * written; `file-routing.ts` decides only how each file is represented there,
 * never by which entry point the files came from.
 *
 * Photos small enough to ride inline are downscaled + base64-encoded
 * client-side and drop an `[image#N]` token at the textarea cursor (removal
 * strips the matching token back out). Their ORIGINAL bytes go up to the
 * box's `_tmp/` dir at the same time, through the same upload as any file,
 * so the message can list `[image#N]: <path>` beside the pixels and the
 * agent has a file to work on, not just a reduced copy to look at
 * (`ImageItem.original`).
 *
 * Everything else — any non-image, and photos over the inline limit — is
 * uploaded to the box's `_tmp/` dir and anchored by a `[file#N]` token carrying
 * only its path, so it adds nothing to the send payload however large it is.
 * A file over 50 MB asks first (`LargeFileDialog.tsx`), then does the same in
 * pieces; one over 1 GB is refused with a toast and never attached.
 * Its token goes in **immediately**, before the bytes have moved, so the user
 * can keep writing around it; the chip shows the upload's progress and the send
 * sites hold until nothing is in flight.
 *
 * A retry needs the original `File`, which is a DOM object the emission store
 * is forbidden to hold (see its serializable-boundary rule). The handles live
 * in a ref here instead, keyed by attachment id, and are dropped when the file
 * is removed or the composer resets.
 *
 * State itself lives in the emission store (`../../input/emission-store.ts`,
 * plan:input-extraction chunk 2). `useChatAttachments`
 * (called at the `InteractiveChat` root) is a thin, NON-reactive binding —
 * action methods only, closing over `emissionStore.get()` for their
 * point-in-time reads. It deliberately does NOT subscribe to the store: like
 * composer text (components/chat/AGENTS.md, "Composer input lives in a store,
 * not root state"), a root-level subscription here would re-render the whole
 * chat subtree — including the companion view pane — on every paste. The
 * reactive read lives in {@link useChatAttachmentValues}, called instead from
 * `ComposerRegion`, a leaf that isn't an ancestor of the companion pane.
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { processImageBlob, unsupportedImageMessage, type ImageFailure } from "../../../lib/image-paste";
import { useComposerFileUploads } from "./composer-file-uploads";
import { useEmissionStore } from "../input-store";
import { useSendWait } from "../conversation/send-wait";
import { toastError } from "../../ui/toast-store";
import { useFilePicker } from "../../ui/fields/field";
import { routeAddedFiles, tooLargeMessage } from "./file-routing";
import { useLargeFileDialog } from "./LargeFileDialog";
import type { EmissionStore, ImageItem, FileItem } from "../../../input/emission-store";
import { composerToken } from "@shared/composer-tokens";

/**
 * Insert a token string (`[imageN]` / `[fileN] `) at the textarea cursor, or
 * append when the textarea isn't focused, restoring the caret afterward.
 * `input` is the current composer text (snapshotted by the caller).
 */
export function insertTokensAtCursor(tokens: string, opts: {
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  alwaysFocus: boolean;
}): void {
  const { input, setInput, textareaRef, alwaysFocus } = opts;
  const ta = textareaRef.current;
  const taFocused = ta !== null && document.activeElement === ta;
  if (!alwaysFocus && !(ta && taFocused)) {
    setInput((prev) => (prev ? prev + " " + tokens + " " : tokens + " "));
    return;
  }
  // `taFocused` is `ta !== null && ...`, so TS already narrows `ta` non-null
  // here; `HTMLTextAreaElement.selectionStart/End` (unlike the input-element
  // form, which can be null for some `type`s) are always numbers.
  const selStart = taFocused ? ta.selectionStart : input.length;
  const selEnd = taFocused ? ta.selectionEnd : selStart;
  const before = input.slice(0, selStart);
  const after = input.slice(selEnd);
  // Pad with a space before/after the tokens (when not already whitespace) so
  // they don't glue to adjacent words and the caret lands ready to keep typing.
  const padBefore = before.length > 0 && !/\s$/.test(before) ? " " : "";
  const padAfter = after.length === 0 || !/^\s/.test(after) ? " " : "";
  setInput(before + padBefore + tokens + padAfter + after);
  const cursorAt = (before + padBefore + tokens + padAfter).length;
  requestAnimationFrame(() => {
    if (ta !== null && ta.isConnected) {
      ta.focus();
      ta.setSelectionRange(cursorAt, cursorAt);
    }
  });
}

/**
 * Reactive read of the attachment slices (images, pending-image count,
 * files). The ONLY subscribing consumer — call this from `ComposerRegion`
 * (or deeper), never from the `InteractiveChat` root; see the module doc.
 */
export function useChatAttachmentValues(): { attachments: ImageItem[]; pendingImageCount: number; fileAttachments: FileItem[] } {
  const emissionStore = useEmissionStore();
  // Third argument is useSyncExternalStore's optional server-snapshot getter;
  // passing the same getter keeps the store correct if it is ever read outside a
  // browser — same convention as useInputValue in input-store.ts.
  const getImages = () => emissionStore.get().images;
  const getPendingImages = () => emissionStore.get().pendingImages;
  const getFiles = () => emissionStore.get().files;
  const attachments = useSyncExternalStore(emissionStore.subscribe, getImages, getImages);
  const pendingImageCount = useSyncExternalStore(emissionStore.subscribe, getPendingImages, getPendingImages);
  const fileAttachments = useSyncExternalStore(emissionStore.subscribe, getFiles, getFiles);
  return { attachments, pendingImageCount, fileAttachments };
}

/**
 * Fills `ensureComposerVisibleRef` with the "make the composer text surface
 * visible" action: on the mobile button bar — which has no textarea and no
 * send button — a token insert would otherwise land in a hidden store with
 * no way to submit it, so it opens typing mode. On desktop the inline
 * textarea is always visible, and during dictation the mic row (whose send
 * sweeps pending attachments) is already on screen — both no-ops.
 *
 * A ref, assigned here and read by `useChatAttachments`, breaks the
 * attach → dispatch → voice ordering cycle (this needs `isTranscribing`,
 * which exists only after the voice hook runs) — same pattern as
 * `clearDraftRef`.
 */
export function useEnsureComposerVisible(opts: {
  ensureComposerVisibleRef: React.MutableRefObject<() => void>;
  isTranscribing: boolean;
  setTypingMode: (v: boolean) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}): void {
  const { ensureComposerVisibleRef, isTranscribing, setTypingMode, textareaRef } = opts;
  useEffect(() => {
    ensureComposerVisibleRef.current = () => {
      if (isTranscribing) return;
      const ta = textareaRef.current;
      if (ta !== null && ta.offsetParent !== null) return; // desktop composer is visible
      setTypingMode(true);
    };
  });
}

/**
 * What a set of files handed to {@link useChatAttachments}'s `addFiles` added
 * to the composer. Counts an uploading file as added — its token and chip are
 * already there, and the send waits for it — so a caller that toasts on
 * "nothing was attached" (the screenshot grab) doesn't misread a slow upload as
 * a failure.
 */
export interface AddFilesOutcome {
  added: number;
}

/** The composer's one file-ingest entry point, shared by picker, paste, drop and screenshot. */
export type AddFiles = (files: File[]) => Promise<AddFilesOutcome>;

export function useChatAttachments(opts: {
  /** The box and conversation the draft would go to now (see `useSendWait`). */
  draftOwner: string;
  emissionStore: EmissionStore;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  /** Opens the mobile typing row when a token insert happens with no visible composer (see useEnsureComposerVisible). */
  ensureComposerVisibleRef: React.MutableRefObject<() => void>;
}) {
  const { emissionStore, textareaRef, ensureComposerVisibleRef } = opts;
  const { editor } = emissionStore;
  const {
    addUploadFiles, uploadImageOriginal, retryFileUpload, awaitPendingUploads,
    forget: forgetUpload, forgetImage: forgetImageUpload, forgetAll: forgetAllUploads,
  } = useComposerFileUploads(editor);
  const { sendWait, waitForUploads } = useSendWait({ draftOwner: opts.draftOwner, awaitPendingUploads });
  /**
   * Downscale, encode and store the photo half of an inline selection,
   * returning the items that made it. Placeholder tiles go up immediately so
   * the gap between cmd-V and the thumbnail isn't a dead beat; each clears as
   * its image finishes.
   */
  const addInlinePhotos = useCallback(async (photos: File[]): Promise<ImageItem[]> => {
    if (photos.length === 0) return [];
    editor.bumpPendingImages(photos.length);
    // Ids are minted up front, in selection order, so the tokens the caller
    // inserts read in the order the user picked — whatever order the encodes
    // finish in. An encode that fails leaves a gap; ids are never reused.
    const ids = photos.map(() => editor.nextImageId());
    // Each photo is independent: the moment ITS encode is done it is added
    // and its original starts uploading, without waiting for its siblings —
    // one stalled encode must not hold every other original off the box. A
    // failure decrements its own pending slot immediately (nothing was
    // added); a success's slot is cleared by `addImage` itself.
    const failures: ImageFailure[] = [];
    const results = await Promise.all(
      photos.map(async (source, i): Promise<ImageItem | null> => {
        const id = ids[i];
        if (id === undefined) return null;
        let p;
        try {
          p = await processImageBlob(source);
        } catch (e) {
          console.error("[chat] Failed to process pasted image:", e);
          failures.push({ file: source, error: e });
          editor.bumpPendingImages(-1);
          return null;
        }
        const item: ImageItem = {
          id,
          mimeType: p.mimeType,
          dataBase64: p.dataBase64,
          objectUrl: p.objectUrl,
          byteLength: p.byteLength,
          original: { status: "uploading", progress: 0 },
        };
        editor.addImage(item); // also decrements the pending count for this image
        // The original goes up as-is — never the reduced copy — so the agent's
        // file is the bytes the user actually has.
        uploadImageOriginal(item.id, source);
        return item;
      })
    );
    const newItems = results.flatMap((item) => (item === null ? [] : [item]));
    // Say so when an image didn't make it. The encoder rejects formats it
    // can't decode (a TIFF outside Safari, some SVGs), and this is the only
    // path such a file has: a console-only log would let a picked file vanish
    // with no signal at all (code-style.md defensiveness rule 5).
    if (failures.length > 0) toastError(unsupportedImageMessage(failures));
    return newItems;
  }, [editor, uploadImageOriginal]);

  /**
   * Attach files that upload ahead of the send. Synchronous: their tokens and
   * chips exist before any bytes move, so the user can keep writing around a
   * file that hasn't landed yet.
   */
  const attachUploads = useCallback((files: File[]): FileItem[] => {
    const items = addUploadFiles(files);
    if (items.length === 0) return items;
    const tokens = items.map((f) => composerToken("file", f.id)).join(" ");
    // Always focus: a file selection comes from an explicit act (the Add menu,
    // a drop), so focus is on the menu button and the user is ready to keep
    // typing after the token.
    insertTokensAtCursor(tokens, { input: emissionStore.get().text, setInput: editor.setText, textareaRef, alwaysFocus: true });
    ensureComposerVisibleRef.current();
    return items;
  }, [addUploadFiles, editor, emissionStore, textareaRef, ensureComposerVisibleRef]);
  const { ask: askAboutLargeFiles, dialog: largeFileDialog } = useLargeFileDialog(attachUploads);

  const addFiles = useCallback(async (files: File[]): Promise<AddFilesOutcome> => {
    if (files.length === 0) return { added: 0 };
    // One routing rule for every entry point — picker, paste, drop, screenshot
    // — so how a file is represented depends on the file set, never on how it
    // arrived (`file-routing.ts`). Both halves land in THIS message.
    //
    // `pendingImages` counts toward the inline bound too: encoding is async, so
    // two fast pastes would otherwise both see zero finished images and both
    // inline.
    const draft = emissionStore.get();
    const routed = routeAddedFiles({
      files,
      existingInlinePhotos: draft.images.length + draft.pendingImages,
    });

    if (routed.tooLarge.length > 0) {
      const sizes = routed.tooLarge.map((file) => `${String(file.size)} bytes ${file.type}`).join(", ");
      console.warn(`[chat] Refused files over the upload limit: ${sizes}`);
      toastError(tooLargeMessage(routed.tooLarge));
    }

    if (routed.large.length > 0) askAboutLargeFiles(routed.large);

    // Uploads first: waiting for the photo half to encode before showing them
    // would hide exactly the progress their chips are here to show.
    const fileItems = attachUploads(routed.upload);

    const imageItems = await addInlinePhotos(routed.inline);
    if (imageItems.length > 0) {
      const imageTokens = imageItems.map((a) => composerToken("image", a.id)).join(" ");
      // A paste must not steal focus, so this half never forces it.
      insertTokensAtCursor(imageTokens, { input: emissionStore.get().text, setInput: editor.setText, textareaRef, alwaysFocus: false });
      ensureComposerVisibleRef.current();
    }
    // Count what actually reached the composer — the screenshot path toasts on
    // 0 (a single-file capture that failed to encode).
    return { added: imageItems.length + fileItems.length };
  }, [editor, emissionStore, textareaRef, ensureComposerVisibleRef, addInlinePhotos, attachUploads, askAboutLargeFiles]);

  const removeAttachment = useCallback((id: number) => {
    const target = emissionStore.get().images.find((a) => a.id === id);
    if (target) {
      try { URL.revokeObjectURL(target.objectUrl); } catch (_e) { /* already revoked — harmless */ }
    }
    // Its original may still be uploading; same rule as a file chip.
    forgetImageUpload(id);
    // Strips the matching `[imageN]` token from the text too.
    editor.removeImage(id);
  }, [editor, emissionStore, forgetImageUpload]);

  const removeFileAttachment = useCallback((id: number) => {
    // The upload may still be running; `setFileState` no-ops once the item is
    // gone, so a late result can't resurrect the chip. Dropping the handle here
    // is what keeps the map from outliving what it backs.
    forgetUpload(id);
    // Strips the matching `[fileN]` token from the text too.
    editor.removeFile(id);
  }, [editor, forgetUpload]);

  /** The Add menu's one file entry opens this picker; routing decides the rest. */
  const filePicker = useFilePicker({ multiple: true, onFiles: (files) => { void addFiles(files); } });

  const resetAttachments = useCallback(() => {
    // Release the object URLs after send — the base64 payload is independent
    // of the object URL, so dropping them doesn't affect the message. The
    // store hands the URLs back rather than revoking them itself (DOM APIs
    // don't belong in the framework-free store).
    forgetAllUploads();
    const { removedImageObjectUrls } = editor.reset("attachments");
    for (const url of removedImageObjectUrls) {
      try { URL.revokeObjectURL(url); } catch (_e) { /* already revoked — harmless */ }
    }
  }, [editor, forgetAllUploads]);

  return {
    fileInput: filePicker.input, largeFileDialog,
    addFiles, removeAttachment, removeFileAttachment, retryFileUpload, sendWait, waitForUploads,
    handleAddFiles: filePicker.open, resetAttachments,
  };
}
