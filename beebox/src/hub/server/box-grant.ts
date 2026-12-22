/**
 * Ask a box to add an email to its own `allowedEmails` (`admin.grantAccess`).
 *
 * Invite acceptance runs in the hub, and on a unit host the hub cannot write a
 * box's files. The call carries the owner's identity over the channel every
 * proxied request uses, so the box applies its ordinary owner check. The hub
 * secret alone would prove nothing there: it rides every member's request too.
 */

import { z } from "zod";
import { forgetHubMeta } from "../../core/hub-meta.js";
import { HUB_EMAIL_HEADER, HUB_SECRET_HEADER, getOwnerEmail } from "../../webapp/auth.js";
import type { GrantAccess } from "../../webapp/server-types.js";
import { fetchEndpoint } from "../endpoint-fetch.js";
import { resolveEndpoint, type EndpointProvider } from "../endpoints.js";

/** Bounds the box's whole answer: a config write and a Git commit. */
const GRANT_DEADLINE_MS = 30_000;

const grantAnswer = z.object({ result: z.object({ data: z.object({ email: z.string() }) }) });

class BoxGrantError extends Error {
  constructor(slug: string, reason: string) {
    super(`box/${slug} did not confirm the access grant: ${reason}`);
    this.name = "BoxGrantError";
  }
}

export function grantThroughBox(options: { endpoints: EndpointProvider; secretFor: (slug: string) => string }): GrantAccess {
  const { endpoints, secretFor } = options;
  return async ({ slug, boxRoot }, email) => {
    const owner = getOwnerEmail();
    if (owner === null) throw new BoxGrantError(slug, "no owner is configured");
    const endpoint = await resolveEndpoint(slug, endpoints);
    if (!endpoint) throw new BoxGrantError(slug, endpoints.unavailable?.(slug) ?? "the box is not running");
    const answer = await fetchEndpoint(endpoint, {
      method: "POST",
      path: `/${slug}/api/trpc/admin.grantAccess`,
      headers: { "content-type": "application/json", [HUB_SECRET_HEADER]: secretFor(slug), [HUB_EMAIL_HEADER]: owner },
      body: JSON.stringify({ email }),
      timeoutMs: GRANT_DEADLINE_MS,
      deadlineMs: GRANT_DEADLINE_MS,
    });
    if (answer.status !== 200) throw new BoxGrantError(slug, `HTTP ${String(answer.status)}`);
    const parsed = grantAnswer.safeParse(JSON.parse(answer.body));
    if (!parsed.success || parsed.data.result.data.email !== email) throw new BoxGrantError(slug, "unexpected answer");
    // The member's next request asks which boxes they may open; the old list says none.
    forgetHubMeta(boxRoot);
  };
}
