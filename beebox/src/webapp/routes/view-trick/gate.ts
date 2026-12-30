/**
 * Who and what may run a trick from a view's button (plan:app-cards-decisions.subplan,
 * Track 4). This is the way in for the box's own pages, not an API: every check
 * refuses when it cannot tell.
 *
 * The browser writes the `Sec-Fetch-*` headers, and page code cannot change
 * them, so another website cannot pass with a signed-in person's cookie. A
 * program that already holds a credential for the box can forge them; it gains
 * nothing that the credential did not give it.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { resolveMobileRequestAuth } from "../../../core/mobile/request-auth.js";
import { trickEntryPoint } from "../../../core/sources/trick-path.js";
import { readLiteralListExport } from "../../../core/views/literal-lists.js";
import { containWithinBox, isWithin } from "../../../lib/box-containment.js";
import { cardTypeFromName } from "../../../shared/card-name.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { getOwnerEmail } from "../../auth.js";
import { canAccessBox } from "../../box-access.js";
import { resolveBoxIdentity } from "../../box-identity.js";
import { requestHasBrowserPass } from "../../browser-pass-request.js";
import { listViews, resolveViewsDir } from "../../views/compiler/compile.js";

export const VIEW_TRICK_BODY = z.strictObject({
  trick: z.string().regex(/^[\da-z][\w-]*$/i),
  view: z.string().regex(/^[\w-]+$/),
  card: z.string().min(1),
  input: z.unknown(),
});
export type ViewTrickRequest = z.infer<typeof VIEW_TRICK_BODY>;

interface Refusal {
  ok: false;
  status: 401 | 403 | 404 | 503;
  error: string;
}

function refuse(status: Refusal["status"], error: string): Refusal {
  return { ok: false, status, error };
}

/** Did a page of this app make the request, by the browser's own word? */
export function fromOwnPage(headers: FastifyRequest["headers"]): boolean {
  const mode = headers["sec-fetch-mode"];
  return headers["sec-fetch-site"] === "same-origin"
    && (mode === "cors" || mode === "same-origin")
    && headers["sec-fetch-dest"] === "empty";
}

/**
 * The caller, for the log, or a refusal. The box's sign-in hook ran already;
 * this asks again, because that hook also admits bearer tokens and open access.
 */
export async function buttonCaller(boxRoot: string, { request, openAccess }: { request: FastifyRequest; openAccess: boolean }): Promise<{ ok: true; caller: string } | Refusal> {
  if (!fromOwnPage(request.headers)) {
    return refuse(403, "Only a view's button can run a trick here, over HTTPS or on localhost. An agent uses bbx trick.");
  }
  // The agent's token and a phone's durable token travel here; a page sends neither.
  if (request.headers.authorization !== undefined) return refuse(403, "A token cannot run a trick here. An agent uses bbx trick.");
  if (requestHasBrowserPass(boxRoot, request.headers)) return { ok: true, caller: "box browser" };
  const phone = await resolveMobileRequestAuth(boxRoot, { cookie: request.headers.cookie });
  if (phone !== null) return { ok: true, caller: `phone ${phone.deviceId}` };
  const identity = await resolveBoxIdentity({ boxRoot, request, openAccess });
  if (identity.source === "unavailable") return refuse(503, "Authentication temporarily unavailable");
  if (identity.source === "open") return refuse(403, "This server runs without sign-in, so a view's button cannot run a trick.");
  if (identity.email === null) return refuse(401, "Not authenticated");
  if (!(await canAccessBox({ boxRoot, email: identity.email, ownerEmail: getOwnerEmail() }))) return refuse(403, "Not authorized for this box");
  return { ok: true, caller: identity.source === "browse" ? "agent browser" : identity.email };
}

/** Is `file` there, and inside the box once links are followed? */
async function reallyInBox(boxRoot: string, file: string): Promise<boolean> {
  try {
    return isWithin(await fs.realpath(boxRoot), await fs.realpath(file));
  } catch (e) {
    if (errnoCode(e) === "ENOENT" || errnoCode(e) === "ENOTDIR") return false;
    throw e;
  }
}

/** The trick to run, when it names this view and the view draws this card. */
export async function buttonTrick(boxRoot: string, asked: ViewTrickRequest): Promise<{ ok: true; tricksDir: string; entryPoint: string } | Refusal> {
  const found = await trickEntryPoint(boxRoot, asked.trick);
  if (found === null || !(await reallyInBox(boxRoot, found.entryPoint))) return refuse(404, `This box has no trick named "${asked.trick}".`);
  const source = await fs.readFile(found.entryPoint, "utf8");
  // A `views` line inside a block comment is one the author turned off.
  const allowed = readLiteralListExport(source.replace(/\/\*.*?\*\//gs, ""), "views");
  if (allowed?.includes(asked.view) !== true) {
    return refuse(403, `The trick "${asked.trick}" does not name this view. Its index.ts needs: export const views = ["${asked.view}"];`);
  }
  const view = (await listViews(boxRoot)).find((one) => one.slug === asked.view);
  const { viewsDir } = await resolveViewsDir(boxRoot);
  if (view === undefined || !(await reallyInBox(boxRoot, path.join(viewsDir, `${asked.view}.tsx`)))) {
    return refuse(404, `This box has no view named "${asked.view}".`);
  }
  const card = path.resolve(boxRoot, asked.card);
  if (containWithinBox(boxRoot, card) === null || !(await reallyInBox(boxRoot, card))) return refuse(404, "The card is not in this box.");
  const type = cardTypeFromName(path.basename(card));
  if (type === undefined || !view.rendersCardTypes.includes(type)) return refuse(403, `The view "${asked.view}" does not draw this card.`);
  return { ok: true, ...found };
}
