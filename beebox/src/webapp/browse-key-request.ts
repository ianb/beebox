/**
 * Did a request to this process use the browse key (`core/browse-key.ts`)?
 *
 * A standalone box server and the hub check the key themselves. A box behind a
 * hub cannot: the key is withheld from it (`lib/credential-env.ts`), so the hub
 * checks it and says so in `x-bbx-browse-key`. The box believes that header
 * only beside the hub's secret. The hub deletes every `x-bbx-*` header a client
 * sends (`stripHubHeaders`), so a client cannot write one.
 *
 * True only says which credential came in. What it means in a box is the box's
 * own setting: `browseKeyOwner` (`box-identity.ts`).
 */

import type { IncomingHttpHeaders } from "node:http";
import { verifyBrowseKey } from "../core/browse-key.js";
import { isHubMode, verifyHubSecret } from "./auth.js";

export const HUB_BROWSE_HEADER = "x-bbx-browse-key";
export const HUB_BROWSE_VERIFIED = "verified";

export function requestHasBrowseKey(request: { headers: IncomingHttpHeaders }): boolean {
  if (isHubMode()) return verifyHubSecret(request) && request.headers[HUB_BROWSE_HEADER] === HUB_BROWSE_VERIFIED;
  return verifyBrowseKey(request.headers);
}
