/**
 * Is the build on disk newer than the one Chrome is running?
 *
 * Clerk is loaded unpacked, and `dist/` is rebuilt when its source lands on
 * main, but Chrome keeps the old background worker until someone presses
 * Reload. `getManifest()` is what Chrome loaded; `manifest.json` is read from
 * disk on each request. `wxt.config.ts` stamps each build's time in
 * `version_name`.
 */

import { isRecord } from "../domain/is-record.js";

/** The `version_name` of a build on disk that is not the running one, or null. */
export async function findNewerBuild(): Promise<string | null> {
  const response = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" });
  const onDisk: unknown = await response.json();
  const name = isRecord(onDisk) ? onDisk["version_name"] : undefined;
  if (typeof name !== "string" || name === chrome.runtime.getManifest().version_name) return null;
  return name;
}

/** Restart Clerk from the files on disk. Closes the popup and the side panel. */
export function reloadExtension(): void {
  chrome.runtime.reload();
}
