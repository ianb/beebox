/**
 * The composer's upload lifecycle: start an upload, track it, retry it, and
 * let a send wait for it. Two kinds of item upload: a non-image file (its
 * chip IS the upload), and an inline image's ORIGINAL (the image rides inline
 * as a reduced copy, and the original file goes up beside it so the agent has
 * bytes to work on — `input/emission-store.ts`, `ImageItem.original`). Both
 * share the identity check, the in-flight tracking, and the retry rule; they
 * differ only in which store field records the state.
 *
 * Split out of `InteractiveChat-attachments.ts` because it owns state that has
 * to live *outside* the emission store. A retry needs the original `File`, and
 * a send needs the in-flight promise — both are DOM/runtime objects, and the
 * store is a serializable value by contract (see `input/emission-store.ts`, the
 * serializable-boundary rule). So the store carries only each file's
 * {@link FileTransferState}, and the un-serializable half lives here in refs.
 *
 * The chip a file gets is written the moment it is picked, before any bytes
 * move, so the user can keep writing around an attachment that hasn't landed —
 * which is what makes the identity check in `runUpload` necessary.
 */

import { useCallback, useEffect, useRef } from "react";
import { getApiBase } from "../../../api";
import { discardLargeUpload, uploadLargeChatFile, type LargeUploadSession } from "../../../lib/large-file-upload";
import { isLargeFile } from "./file-routing";
import { ChatFileUploadError, uploadChatFile } from "../../../lib/file-upload";
import { startTimeLeft } from "../../../lib/time-left";
import { errorMessage } from "@shared/error-guards";
import type { EmissionStore, FileItem, FileTransferState } from "../../../input/emission-store";

export interface ComposerFileUploads {
  /** Register a picked set, start their uploads, and return the items created. */
  addUploadFiles: (files: File[]) => FileItem[];
  /**
   * Start uploading an inline image's original; the image item must already
   * be in the store. Silent: nothing in the UI shows this upload, and a
   * failure only means the message lists no file for that image.
   */
  uploadImageOriginal: (id: number, file: File) => void;
  /** Re-run a failed upload from the handle kept for it. */
  retryFileUpload: (id: number) => void;
  /** Resolves once no upload is still running, or a file has failed: a send cannot go then. Never rejects. */
  awaitPendingUploads: () => Promise<void>;
  /** Drop one file's handles — its chip was removed. */
  forget: (id: number) => void;
  /** Drop one image's original handles — its tile was removed or its encode failed. */
  forgetImage: (id: number) => void;
  /** Drop every handle — the composer reset. */
  forgetAll: () => void;
}

/** Which store field an upload's state lands in. Ids are per kind, so the maps are too. */
type UploadKind = "file" | "image";

/**
 * One run of one file's upload. The object itself is the identity a result is
 * checked against, so a retry is a different attempt on the same `File`.
 */
interface Attempt {
  readonly file: File;
  readonly controller: AbortController;
  /** For a file that goes in pieces: what the box has of it, which a retry continues. */
  readonly large: LargeUploadSession | null;
}

/**
 * Stop an attempt whose attachment is gone, on this side and on the box. Never
 * for a file that has landed: another tab may have sent it. The sweep has those.
 */
function discard(attempt: Attempt): void {
  attempt.controller.abort();
  if (attempt.large !== null) discardLargeUpload(attempt.large);
}

export function useComposerFileUploads(editor: EmissionStore["editor"]): ComposerFileUploads {
  /**
   * The latest attempt for each attachment that has not landed: its `File` is
   * what a retry sends. Entries are dropped on success, removal and reset, so
   * this never outlives the chips it backs.
   */
  const attemptsRef = useRef({ file: new Map<number, Attempt>(), image: new Map<number, Attempt>() });
  /**
   * The in-flight upload for each item, so a send can wait on them. Settles
   * (never rejects) as each upload reaches `uploaded` or `failed` — the outcome
   * is read off the store, not off the promise.
   */
  const uploadsInFlightRef = useRef({ file: new Map<number, Promise<void>>(), image: new Map<number, Promise<void>>() });

  /** Settles when the last large upload asked for has ended: they go one at a time. */
  const largeTurnRef = useRef<Promise<unknown>>(Promise.resolve());

  const setState = useCallback((kind: UploadKind, opts: { id: number; state: FileTransferState }): void => {
    if (kind === "file") editor.setFileState(opts);
    else editor.setImageOriginal(opts);
  }, [editor]);

  const runUpload = useCallback(async (kind: UploadKind, { id, attempt }: { id: number; attempt: Attempt }): Promise<void> => {
    // An id is not a durable address: `reset("attachments")` restarts the
    // counter at 1, so after a send the next attachment can be minted with an
    // id an upload that is still settling holds. Without this check that
    // result lands on whoever owns the id now, stamping a stranger's chip
    // `uploaded` with this file's path: the wrong file under the right name,
    // throwing nothing. The attempt map is the identity — deleted on removal,
    // cleared on reset, a different attempt on a re-minted id.
    const attempts = attemptsRef.current[kind];
    const stillOurs = () => attempts.get(id) === attempt;
    const { file, controller, large } = attempt;
    let sent = 0;
    const timeLeft = startTimeLeft(file.size);
    const onProgress = (fraction: number): void => {
      if (!stillOurs()) return;
      sent = fraction;
      setState(kind, { id, state: { status: "uploading", progress: fraction, secondsLeft: timeLeft(fraction * file.size) } });
    };
    try {
      const uploaded = await (large === null
        // Every attachment of one message shares the draft's batch directory.
        ? uploadChatFile(file, { batch: editor.uploadBatch(), signal: controller.signal, onProgress })
        : uploadLargeChatFile(file, {
          session: large,
          signal: controller.signal,
          onSent: (bytes) => { onProgress(bytes / file.size); },
          onWaiting: () => {
            if (stillOurs()) setState(kind, { id, state: { status: "uploading", progress: sent, waiting: true } });
          },
        }));
      if (!stillOurs()) return;
      attempts.delete(id);
      setState(kind, { id, state: { status: "uploaded", path: uploaded.path } });
    } catch (e) {
      // Removed or reset: the abort is the person's own act, not a failure.
      if (!stillOurs()) return;
      const failure = e instanceof ChatFileUploadError ? e : null;
      console.error(
        `[chat] Failed to upload ${kind === "file" ? "file" : "image original"}: ${failure?.kind ?? "unexpected"}, ${String(file.size)} bytes, ${String(Math.round(sent * 100))}% sent:`,
        e,
      );
      // Keep the attempt: a retry takes its file from there.
      setState(kind, {
        id,
        state: { status: "failed", message: errorMessage(e), ...(failure?.final === true ? { final: true } : {}) },
      });
    }
  }, [editor, setState]);

  /** Hold an upload's promise until it settles, so a send can wait on it. */
  const track = useCallback((kind: UploadKind, { id, running }: { id: number; running: Promise<void> }): void => {
    const inFlight = uploadsInFlightRef.current[kind];
    const done = running.finally(() => {
      // Only clear the entry if it is still THIS run — a retry replaces it.
      if (inFlight.get(id) === done) inFlight.delete(id);
    });
    inFlight.set(id, done);
  }, []);

  const awaitPendingUploads = useCallback(async (): Promise<void> => {
    // A retry started while we wait registers a new promise, so loop until the
    // maps are genuinely empty rather than snapshotting them once.
    const { file, image } = uploadsInFlightRef.current;
    // An attempt that is kept but not running is a failed one.
    const fileFailed = () => [...attemptsRef.current.file.keys()].some((id) => !file.has(id));
    while ((file.size > 0 || image.size > 0) && !fileFailed()) {
      await Promise.race([...file.values(), ...image.values()]);
    }
  }, []);

  /** Start (or restart) one upload under `kind`, keeping its file for retry. */
  const start = useCallback((kind: UploadKind, { id, file }: { id: number; file: File }): void => {
    const attempts = attemptsRef.current[kind];
    const large = isLargeFile(file) ? attempts.get(id)?.large ?? { apiBase: getApiBase(), uploadId: null } : null;
    const attempt: Attempt = { file, controller: new AbortController(), large };
    attempts.set(id, attempt);
    if (large === null) {
      track(kind, { id, running: runUpload(kind, { id, attempt }) });
      return;
    }
    const removed = new Promise<void>((resolve) => { attempt.controller.signal.addEventListener("abort", () => { resolve(); }); });
    const running = Promise.race([largeTurnRef.current, removed]).then(() => runUpload(kind, { id, attempt }));
    // The next one waits for those ahead of this one too, even if this is removed first.
    largeTurnRef.current = Promise.all([largeTurnRef.current, running]);
    track(kind, { id, running });
  }, [runUpload, track]);

  const addUploadFiles = useCallback((others: File[]): FileItem[] => {
    const items: FileItem[] = others.map((f) => ({
      id: editor.nextFileId(),
      originalName: f.name,
      size: f.size,
      mimetype: f.type === "" ? "application/octet-stream" : f.type,
      state: { status: "uploading", progress: 0 },
    }));
    for (const [i, item] of items.entries()) {
      const file = others[i];
      if (file === undefined) continue;
      editor.addFile(item);
      start("file", { id: item.id, file });
    }
    return items;
  }, [editor, start]);

  const uploadImageOriginal = useCallback((id: number, file: File): void => {
    start("image", { id, file });
  }, [start]);

  const retry = useCallback((kind: UploadKind, id: number): void => {
    // Only files offer a retry; an image's original upload is silent.
    const file = attemptsRef.current[kind].get(id)?.file;
    if (file === undefined) {
      // The handle is gone only if the page reloaded under a restored draft.
      // Restore drops every unfinished file (it has no path, so
      // `partitionFiles` classes it dead) — so this is a state that shouldn't
      // arise rather than one to paper over.
      setState(kind, { id, state: { status: "failed", message: "This file can't be retried. Remove it and pick it again.", final: true } });
      return;
    }
    setState(kind, { id, state: { status: "uploading", progress: 0 } });
    start(kind, { id, file });
  }, [setState, start]);

  const retryFileUpload = useCallback((id: number) => { retry("file", id); }, [retry]);

  const forgetKind = useCallback((kind: UploadKind, id: number) => {
    // Dropped before the abort, so `runUpload` sees that the attempt is no
    // longer its item's and stays silent. The abort ends the transfer, and
    // releases a send that is already waiting on it.
    const attempt = attemptsRef.current[kind].get(id);
    attemptsRef.current[kind].delete(id);
    if (attempt !== undefined) discard(attempt);
    uploadsInFlightRef.current[kind].delete(id);
  }, []);

  const forget = useCallback((id: number) => { forgetKind("file", id); }, [forgetKind]);
  const forgetImage = useCallback((id: number) => { forgetKind("image", id); }, [forgetKind]);

  const forgetAll = useCallback(() => {
    const { file, image } = attemptsRef.current;
    const dropped = [...file.values(), ...image.values()];
    file.clear();
    image.clear();
    for (const attempt of dropped) discard(attempt);
    uploadsInFlightRef.current.file.clear();
    uploadsInFlightRef.current.image.clear();
  }, []);

  // Another box has another draft, whose ids start over: nothing of the old
  // one's may answer for them, or hold its sends.
  useEffect(() => forgetAll, [editor, forgetAll]);

  return {
    addUploadFiles, uploadImageOriginal, retryFileUpload,
    awaitPendingUploads, forget, forgetImage, forgetAll,
  };
}
