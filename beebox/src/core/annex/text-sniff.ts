/**
 * Is this file text? Git's own answer, so the unlisted-binary guard and
 * `git diff` agree on which files are binary.
 *
 * Git calls a buffer binary when a NUL byte appears in its first 8000 bytes
 * (`buffer_is_binary`, `FIRST_FEW_BYTES` in git's `xdiff-interface.c`). Large
 * text in an attach scope stays in git: it compresses and deltas well, and
 * `git grep` and `git log -p` still read it. See plan:attach-guard-bin-text.
 *
 * Known gaps, accepted: UTF-16 text holds NUL bytes and counts as binary; a
 * binary payload behind a NUL-free 8000-byte prefix counts as text.
 */

import * as fs from "node:fs/promises";

/** How many leading bytes the sniff reads. */
export const TEXT_SNIFF_BYTES = 8000;

/** True when `head` (the file's first {@link TEXT_SNIFF_BYTES} bytes or fewer) holds no NUL byte. */
export function looksLikeText(head: Uint8Array): boolean {
  return !head.subarray(0, TEXT_SNIFF_BYTES).includes(0);
}

/** The first {@link TEXT_SNIFF_BYTES} bytes of a file on disk. */
export async function readFileHead(absPath: string): Promise<Uint8Array> {
  const handle = await fs.open(absPath, "r");
  try {
    const buffer = new Uint8Array(TEXT_SNIFF_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, TEXT_SNIFF_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}
