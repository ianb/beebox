/** Asks before a large file starts to upload: it costs time and data, and a drop is easy to do by mistake. */

import { useCallback, useState, type ReactNode } from "react";
import { humanBytes } from "@shared/human-bytes";
import { Button } from "../../ui/Button";
import { List } from "../../ui/List";
import { ModalDialog } from "../../ui/ModalDialog";

/** `ask` opens the dialog for these files; `onAccept` gets them if the person says yes. Nothing exists for a file before that. */
export function useLargeFileDialog(onAccept: (files: File[]) => void): { ask: (files: File[]) => void; dialog: ReactNode } {
  const [files, setFiles] = useState<File[]>([]);
  const ask = useCallback((more: File[]) => { setFiles((current) => [...current, ...more]); }, []);
  const close = () => { setFiles([]); };
  const dialog = files.length === 0 ? null : (
    <LargeFileDialog files={files} onCancel={close} onUpload={() => { close(); onAccept(files); }} />
  );
  return { ask, dialog };
}

export function LargeFileDialog({ files, onUpload, onCancel }: {
  files: ReadonlyArray<Pick<File, "name" | "size">>;
  onUpload: () => void;
  onCancel: () => void;
}) {
  const [only] = files;
  const one = files.length === 1;
  const total = humanBytes(files.reduce((sum, file) => sum + file.size, 0));
  return (
    <ModalDialog open labelledBy="large-file-title" initialFocus="#bbx-large-file-upload" onCancel={onCancel}>
      <h2 id="large-file-title" className="text-lg font-semibold text-warm-900 break-words">
        {one ? `Upload ${only?.name ?? "this file"}?` : `Upload ${String(files.length)} large files?`}
      </h2>
      {one ? null : (
        <List marker="disc" gap="xs" className="mt-2 text-sm text-warm-800">
          {files.map((file, i) => <li key={i} className="break-words">{file.name} ({humanBytes(file.size)})</li>)}
        </List>
      )}
      <p className="mt-2 text-sm text-warm-700">
        {one ? `It is ${total}. The box deletes it` : `They are ${total} together. The box deletes them`} after a week unless {one ? "it is" : "they are"} filed.
      </p>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button id="bbx-large-file-cancel" intent="secondary" onClick={onCancel}>Cancel</Button>
        <Button id="bbx-large-file-upload" intent="primary" onClick={onUpload}>Upload</Button>
      </div>
    </ModalDialog>
  );
}
