/**
 * `POST /<slug>/api/view-trick`: a view's button runs a box trick and gets the
 * JSON it printed. Only the `runTrick` view helper calls it; `gate.ts` says who
 * is refused. It sends no CORS header, and it commits nothing: a commit of all
 * that changed could take a chat's unfinished edit.
 */

import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { getBoxTimeISO } from "../../../lib/time.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { buttonCaller, buttonTrick, VIEW_TRICK_BODY } from "./gate.js";
import { logViewTrick } from "./log.js";
import { runButtonTrick, type ButtonRun } from "./run.js";

const MAX_BODY_BYTES = 64 * 1024;

export function registerViewTrickRoute({ server, boxRoot }: { server: FastifyInstance; boxRoot: string }): void {
  server.post<{ Body: unknown }>("/api/view-trick", { bodyLimit: MAX_BODY_BYTES }, async (request, reply) => {
    const who = await buttonCaller(boxRoot, { request, openAccess: server.openAccess });
    if (!who.ok) return reply.status(who.status).send({ error: who.error });
    const body = VIEW_TRICK_BODY.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: "The request does not name a trick, a view and a card." });
    const asked = body.data;
    const trick = await buttonTrick(boxRoot, asked);
    if (!trick.ok) return reply.status(trick.status).send({ error: trick.error });

    const reference = randomUUID().slice(0, 8);
    const run = await runButtonTrick({ boxRoot, tricksDir: trick.tricksDir, name: asked.trick, entryPoint: trick.entryPoint, input: asked.input })
      .catch((e: unknown): ButtonRun => ({ kind: "broken", detail: errorMessage(e) }));
    if (run.kind === "broken") console.error(`[view-trick] ${reference} ${asked.trick} from ${asked.view}: ${run.detail}`);
    await logViewTrick(boxRoot, {
      at: getBoxTimeISO(boxRoot), caller: who.caller, trick: asked.trick, view: asked.view, card: asked.card,
      input: JSON.stringify(asked.input ?? null), result: run.kind, reference,
    }).catch((e: unknown) => { console.error(`[view-trick] ${reference} could not be logged: ${errorMessage(e)}`); });

    switch (run.kind) {
      case "answered":
        return reply.status(200).send({ value: run.value });
      case "refused":
        return reply.status(422).send({ error: run.error });
      case "broken":
        return reply.status(502).send({ error: `The script did not finish (reference ${reference}).` });
    }
  });
}
