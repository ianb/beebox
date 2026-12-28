/** Whether a box-relative path is inside the box's trash folder, where `bbx rm` and "Move to Trash" put a file. */
export function isInTrash(path: string): boolean {
  return /^\/?_bookkeeping\/trash\/./.test(path);
}
