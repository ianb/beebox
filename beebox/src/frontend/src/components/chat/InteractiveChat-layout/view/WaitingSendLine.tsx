/**
 * Says that the message is waiting for its uploads, for how long, and how to
 * take it back. Shown above the composer row, on desktop and phone.
 */

import { useSyncExternalStore } from "react";
import { InlineAction } from "../../../ui/InlineAction";
import { timeLeftLabel } from "../../../../lib/time-left";
import type { EmissionDraft } from "../../../../input/emission-store";
import { useEmissionStore } from "../../input-store";
import { useShownSendWait, type WaitingSend } from "../../conversation/send-wait";

/** What the message is waiting for, and how far along it is (null when only photos are left: their upload is not shown). */
export function describeUploads(draft: Pick<EmissionDraft, "files" | "images">): { what: string; progress: string | null } {
  const files = draft.files.flatMap((file) => (file.state.status === "uploading" ? [{ ...file, state: file.state }] : []));
  const [first] = files;
  if (first === undefined) {
    const photos = draft.images.filter((image) => image.original.status === "uploading").length;
    return { what: photos > 1 ? `${String(photos)} photos` : "a photo", progress: null };
  }
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const sent = files.reduce((sum, file) => sum + file.size * file.state.progress, 0);
  const left = files.map((file) => file.state.secondsLeft);
  const longest = left.includes(undefined) ? null : Math.max(...left.flatMap((seconds) => seconds ?? []));
  const percent = `${String(Math.floor((100 * sent) / Math.max(1, total)))}%`;
  const note = files.some((file) => file.state.waiting === true) ? "waiting for the connection" : longest === null ? null : timeLeftLabel(longest);
  return {
    what: files.length === 1 ? first.originalName : `${String(files.length)} files`,
    progress: note === null ? percent : `${percent}, ${note}`,
  };
}

export function WaitingSendLine() {
  const waiting = useShownSendWait();
  return waiting === null ? null : <Line waiting={waiting} />;
}

function Line({ waiting }: { waiting: WaitingSend }) {
  const { spoken, cancel: handleCancel } = waiting;
  const store = useEmissionStore();
  const { what, progress } = describeUploads(useSyncExternalStore(store.subscribe, store.get, store.get));
  return (
    // Stacked on a phone: the keyboard buttons float over the right end of the line below.
    <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 px-3 py-2 border-t border-warm-300 bg-warm-100 text-sm text-warm-800">
      <div className="min-w-0">
        {/* Only this sentence is announced: the count beside it changes many times a second. */}
        <span role="status" className="break-words">Waiting for {what} to upload. Your message will send then.</span>
        {progress === null ? null : <span className="ml-1 text-warm-700 tabular-nums">{progress}</span>}
        {spoken === null ? null : <p className="truncate text-warm-700">{spoken}</p>}
      </div>
      <InlineAction id="bbx-composer-cancel-waiting-send" onClick={handleCancel} className="shrink-0">Don&apos;t send yet</InlineAction>
    </div>
  );
}
