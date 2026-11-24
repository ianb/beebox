/**
 * The work-hold wire contract (`../webapp/server/work-hold.ts`), shared by the box server,
 * the hub's relay, and their tests. Kept apart from that module so the
 * hub does not load the chat runtime to speak it.
 */

import crypto from "node:crypto";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { serverSecret } from "./server-secrets.js";

export const WORK_HOLD_PATH = "/healthz/work";

/**
 * The answer, the same from a box server and from the hub's relay. `reasons`
 * name the work (the hub prefixes each with `<slug>: `); `unanswered` names
 * boxes the hub asked that gave no answer.
 */
export const workHoldSchema = z.object({
  held: z.boolean(),
  reasons: z.array(z.string()),
  unanswered: z.array(z.string()),
});
export type WorkHold = z.infer<typeof workHoldSchema>;

/**
 * Whether the request carries the dev router's probe key
 * (`Authorization: Bearer $BBX_WORK_PROBE_KEY`). False when the key is unset,
 * which is every production process.
 */
export function verifyWorkProbeKey(request: Pick<FastifyRequest, "headers">): boolean {
  const key = serverSecret("BBX_WORK_PROBE_KEY");
  if (key === undefined || key === "") return false;
  const auth = request.headers.authorization;
  if (typeof auth !== "string") return false;
  // Compare bytes: a non-ASCII header can match in string length and not in bytes.
  const given = Buffer.from(auth);
  const expected = Buffer.from(`Bearer ${key}`);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
