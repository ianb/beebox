/**
 * Agent-initiated card open (`bbx chat open`, `plan:agent-open-card`): the chat
 * agent puts an existing card in front of the person, beside the chat, through
 * the browser tab holding a specific chat session.
 *
 * POST /api/chat/open/request     — long-poll from `bbx chat open`
 * POST /api/chat/open/:requestId  — a tab's answer: JSON `{ack:true}`,
 *                                   `{shown:true, placement, channel}`, or
 *                                   `{failed:"…"}`
 *
 * The same shape as `ui-routes.ts`: the request parks in
 * {@link createPendingBrowserRequests} with a 2 s ack window, so `no-client`
 * (no tab took it) and `timeout` (a tab took it and never confirmed)
 * stay distinct. The id is minted server-side and broadcast on a transient
 * `open-card-request` bus event.
 *
 * Before anything is broadcast the route checks what the client cannot report
 * back: that the card exists, and that a `?viewState=` the agent wrote is
 * valid (the client drops an invalid one with only a console warning, which
 * would read as `shown`).
 *
 * Auth mirrors the ui routes: the REQUEST route requires the per-box agent
 * bearer and 403s a plain user session; the ANSWER route is user-session
 * authed, because the browser tab posts it.
 */

import type { FastifyReply } from "fastify";
import { z } from "zod";
import { assertNever } from "../../../shared/invariant.js";
import { verifyAgentBearer } from "../../../core/agent/token.js";
import { createPendingBrowserRequests, type PendingOutcome } from "../../../core/pending-browser-request.js";
import { resolveExistingCard, stripRefusalMessage } from "../../../core/chat/strip.js";
import { parseRef } from "../../../shared/ref-path/core.js";
import { validateViewState } from "../../../shared/view-state.js";
import {
  OPEN_REASON_MAX_CHARS,
  normalizeOpenReason,
  openCardAnswerSchema,
  type OpenCardShown,
} from "../../../shared/open-card-request.js";
import type { ChatRoutesContext } from "./context.js";
import { BROWSER_UNANSWERED_STATUS } from "./helpers.js";

const DEFAULT_TIMEOUT_MS = 15_000;
/** Kept above {@link ACK_WINDOW_MS} so `no-client` can still resolve before the overall timeout. */
const MIN_TIMEOUT_MS = 3_000;
const MAX_TIMEOUT_MS = 60_000;
/** How long a request waits for a tab to ack before resolving `no-client`. */
const ACK_WINDOW_MS = 2_000;

/** A pending id is always a `crypto.randomUUID`. */
const REQUEST_ID_RE = /^[\da-f-]{36}$/;

export type OpenCardFulfillment = { kind: "shown"; shown: OpenCardShown } | { kind: "failed"; reason: string };

const requestBodySchema = z
  .object({
    session: z.string().min(1),
    target: z.string().min(1),
    why: z.string(),
    timeoutMs: z.number().optional(),
  })
  .strict();

/** The `viewState` query value of a target, when it has one that is not valid view state. */
function invalidViewState(query: string | undefined): string | null {
  if (query === undefined) return null;
  // The browser applies the last `viewState` entry (`parseViewQuery`), so that is the one to check.
  const raw = new URLSearchParams(query).getAll("viewState").at(-1);
  if (raw === undefined) return null;
  try {
    if (validateViewState(JSON.parse(raw))) return null;
  } catch (_e) {
    // Malformed JSON is reported the same way as a wrong shape, below.
  }
  return raw;
}

/** The canonical card path with the agent's own query and fragment kept. */
function canonicalTarget(path: string, ref: { query?: string | undefined; fragment?: string | undefined }): string {
  const query = ref.query === undefined || ref.query === "" ? "" : `?${ref.query}`;
  const fragment = ref.fragment === undefined || ref.fragment === "" ? "" : `#${ref.fragment}`;
  return `${path}${query}${fragment}`;
}

function respondToOutcome(reply: FastifyReply, { outcome, path, why }: { outcome: PendingOutcome<OpenCardFulfillment>; path: string; why: string }): unknown {
  switch (outcome.status) {
    case "no-client":
    case "none":
      // Opens never call reportNone, so `none` cannot occur; it means no tab answered.
      return reply.status(BROWSER_UNANSWERED_STATUS).send({ error: "no-client" });
    case "timeout":
      return reply.status(BROWSER_UNANSWERED_STATUS).send({ error: "timeout" });
    case "fulfilled": {
      const { fulfillment } = outcome;
      switch (fulfillment.kind) {
        case "failed":
          return reply.status(BROWSER_UNANSWERED_STATUS).send({ error: "failed", reason: fulfillment.reason });
        case "shown":
          return reply.status(200).send({ shown: path, placement: fulfillment.shown.placement, channel: fulfillment.shown.channel, why });
        default:
          return assertNever(fulfillment);
      }
    }
    default:
      return assertNever(outcome);
  }
}

export function registerChatOpenRoutes(ctx: ChatRoutesContext): void {
  const { server, boxRoot, eventBus } = ctx;
  const pendingRequests = createPendingBrowserRequests<OpenCardFulfillment>();

  server.post<{ Body: unknown }>("/api/chat/open/request", async (request, reply) => {
    if (!verifyAgentBearer(boxRoot, request.headers["authorization"])) {
      return reply.status(403).send({
        error: "forbidden",
        message: "Card opens are agent-initiated (loopback bearer required)",
      });
    }
    const parsed = requestBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        error: "bad-request",
        message: "Expected { session: string, target: string, why: string, timeoutMs?: number }",
      });
    }
    const { session, target } = parsed.data;
    const why = normalizeOpenReason(parsed.data.why);
    if (why === "" || why.length > OPEN_REASON_MAX_CHARS) {
      return reply.status(400).send({
        error: "bad-why",
        message: `--why must be a reason of 1-${OPEN_REASON_MAX_CHARS} characters, shown to the person under the card`,
      });
    }

    const card = await resolveExistingCard(boxRoot, target);
    if (!card.ok) {
      return reply.status(422).send({ error: card.error.refusal, message: stripRefusalMessage(target, card.error) });
    }
    const ref = parseRef(target);
    const badState = invalidViewState(ref.query);
    if (badState !== null) {
      return reply.status(422).send({
        error: "bad-view-state",
        message: `viewState is not a JSON object of view state: ${badState.slice(0, 200)}`,
      });
    }

    const requestedTimeout = parsed.data.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeoutMs = Math.min(Math.max(requestedTimeout, MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
    const { requestId, outcome } = pendingRequests.create({ timeoutMs, ackGraceMs: ACK_WINDOW_MS });
    // Wall-clock, as the pending timers and the browser's `Date.now()` are: a
    // simulated box clock (`BBX_TIME`) must not expire the request on arrival.
    const expiresAt = new Date(Date.now() + timeoutMs).toISOString();
    // `shown` echoes the whole target, so the agent sees its place and state were sent.
    const shownTarget = canonicalTarget(card.value.path, ref);
    eventBus.emitTransient("open-card-request", {
      requestId,
      session,
      target: shownTarget,
      expiresAt,
    });

    // Cancel only on a genuine CLI disconnect; see `screenshot-routes.ts`.
    let onClose: (() => void) | undefined;
    const aborted = new Promise<"aborted">((resolve) => {
      onClose = () => {
        if (!reply.raw.writableFinished) resolve("aborted");
      };
      reply.raw.on("close", onClose);
    });
    const result = await Promise.race([outcome, aborted]);
    if (onClose) reply.raw.off("close", onClose);
    if (result === "aborted") {
      pendingRequests.cancel(requestId);
      reply.hijack();
      return reply;
    }
    return respondToOutcome(reply, { outcome: result, path: shownTarget, why });
  });

  server.post<{ Params: { requestId: string }; Body: unknown }>("/api/chat/open/:requestId", async (request, reply) => {
    const { requestId } = request.params;
    if (!REQUEST_ID_RE.test(requestId)) {
      return reply.status(400).send({ error: "bad-request-id" });
    }
    const parsed = openCardAnswerSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        error: "bad-answer",
        message: 'Expected {"ack":true}, {"shown":true,"placement":…,"channel":…}, or {"failed":"<reason>"}',
      });
    }
    const answer = parsed.data;
    const settled =
      "ack" in answer
        ? pendingRequests.ack(requestId)
        : "failed" in answer
          ? pendingRequests.fulfill(requestId, { kind: "failed", reason: answer.failed })
          : pendingRequests.fulfill(requestId, { kind: "shown", shown: answer });
    if (!settled) {
      // Another tab's answer won, the request already resolved (`no-client`,
      // timeout), or the CLI went away. The tab must not open on a 404 ack.
      return reply.status(404).send({ error: "unknown-request" });
    }
    return { ok: true };
  });
}
