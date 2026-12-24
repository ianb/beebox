/**
 * Reading the tab strip stored under `bbx:sidecar-tabs`, which the workspace
 * imports into its own saved arrangement (`storage.ts`).
 *
 * A stored strip is untrusted input by the time it is read back (an earlier
 * bundle wrote it, or a person edited it), so every entry is re-parsed through
 * `parseViewUrl` and a bad one is dropped on its own rather than taking the
 * strip with it (engineering principle 3).
 */

import { errorMessage } from "@shared/error-guards";
import { isRecord } from "@shared/is-record";
import { parseViewUrl } from "../../../lib/view-url";
import { type SidecarState, type SidecarTab } from "../sidecar-tabs";

const KEY_PREFIX = "bbx:sidecar-tabs";

/**
 * `sessionInput` is the chat's own identity: an existing session id, or the
 * literal "new" before the first turn assigns one
 * (`InteractiveChat.tsx` — `sessionInput`).
 */
export function sidecarTabsKey({ boxSlug, sessionInput }: { boxSlug: string | undefined; sessionInput: string }): string {
  return `${KEY_PREFIX}:${boxSlug ?? "default"}:${sessionInput}`;
}

function parseTab(value: unknown): SidecarTab | null {
  if (!isRecord(value)) return null;
  const { url, label, pinned, lastActiveAt } = value;
  if (typeof url !== "string" || url === "") return null;
  const target = parseViewUrl(url);
  if (target.path === "") return null;
  return {
    target,
    label: typeof label === "string" && label !== "" ? label : target.path,
    pinned: pinned === true,
    lastActiveAt: typeof lastActiveAt === "number" && Number.isFinite(lastActiveAt) ? lastActiveAt : 0,
  };
}

/** Parse a stored strip, dropping whatever no longer makes sense. */
export function parseSidecarState(raw: string | null): SidecarState | null {
  if (raw === null || raw === "") return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (e) {
    console.warn(`[sidecar-tabs] discarding unparseable strip: ${errorMessage(e)}`);
    return null;
  }
  if (!isRecord(value) || !Array.isArray(value["tabs"])) return null;
  const parsed = value["tabs"].map(parseTab).filter((t): t is SidecarTab => t !== null);
  // One tab per path is an invariant of the strip (the React keys and every
  // workspace action look tabs up by path). A hand-edited or double-written
  // store could carry the same path twice, which would render two tabs that act
  // as one; keep the last, which is the more recently written.
  const tabs = [...new Map(parsed.map((t) => [t.target.path, t])).values()];
  if (tabs.length === 0) return null;
  // An active path naming a tab that did not survive the parse would leave the
  // pane rendering nothing; fall back to the last tab, which is where an open
  // leaves you.
  const stored = value["activePath"];
  const activePath = typeof stored === "string" && tabs.some((t) => t.target.path === stored)
    ? stored
    : (tabs.at(-1)?.target.path ?? null);
  return { tabs, activePath };
}
