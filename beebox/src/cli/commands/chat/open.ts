/**
 * `bbx chat open <card> --why "<reason>"` — open an existing card in front of
 * the person, beside the chat, through their open chat client
 * (`plan:agent-open-card`). The client opens it as if they had clicked a link
 * to it and keeps keyboard focus where it was. The chat shows the open, with
 * the reason, as its own row in the reply, read from this command's output.
 *
 * The target takes the chat-link form: `#<heading id>` or `#/Section/Path`
 * scrolls to a place, `?viewState=<percent-encoded JSON>` sets a view's state,
 * `?full=1` shows the card alone on a wide screen.
 *
 * Prints one line. Exit 0 only when a client confirmed the card is shown; any
 * other outcome means it may not be on screen, and the line says to link it.
 */

import { Command } from "commander";

import { isRecord } from "../../../shared/is-record.js";
import { formatCardOpenResult, isOpenPlacement } from "../../../shared/open-card-request.js";
import { resolveChatSessionId } from "../../../core/chat/session/id-file.js";
import { loopbackHeaders } from "../../lib/loopback-headers.js";

interface OpenOptions {
  why: string;
  session?: string;
  timeout?: string;
}

const LINK_INSTEAD = "link the card in your reply instead";

/** The line `bbx chat open` prints for a server answer, and whether it is success. */
export function openOutcomeLine(status: number, parsed: unknown): { ok: boolean; line: string } {
  const bag = isRecord(parsed) ? parsed : {};
  if (status === 200 && typeof bag["shown"] === "string") {
    return {
      ok: true,
      line: formatCardOpenResult({
        target: bag["shown"],
        placement: isOpenPlacement(bag["placement"]) ? bag["placement"] : "beside-chat",
        channel: typeof bag["channel"] === "string" ? bag["channel"] : "unknown",
        why: typeof bag["why"] === "string" ? bag["why"] : "",
      }),
    };
  }
  const error = typeof bag["error"] === "string" ? bag["error"] : "";
  switch (error) {
    case "no-client":
      return { ok: false, line: `no-client: no screen is showing this conversation; ${LINK_INSTEAD}` };
    case "timeout":
      return { ok: false, line: `timeout: a screen saw the request but did not confirm; it may be open; ${LINK_INSTEAD}` };
    case "failed": {
      const reason = typeof bag["reason"] === "string" ? bag["reason"] : "unknown";
      return { ok: false, line: `failed: ${reason}; ${LINK_INSTEAD}` };
    }
    default: {
      const message = typeof bag["message"] === "string" ? bag["message"] : `server returned ${status}`;
      return { ok: false, line: error === "" ? `error: ${message}` : `${error}: ${message}` };
    }
  }
}

export const openCommand = new Command("open")
  .description("Open an existing card beside the chat on the person's screen; the chat shows the open with your reason")
  .argument("<card>", "Box path of the card, as in a chat link: /_content/Lesson.doc.card, …#heading-id, …?viewState=<JSON>, …?full=1 (alone, with no chat beside it)")
  .requiredOption("--why <reason>", "One line shown in the chat with the open: why it is open (\"the exercise we're about to do\")")
  .option("--session <id>", "Target chat session ID (defaults to BBX_CHAT_SESSION_ID)")
  .option("--timeout <seconds>", "How long to wait for the client to confirm (default 15)")
  .action(async (card: string, options: OpenOptions) => {
    const label = "bbx chat open";
    const serverUrl = process.env.BBX_SERVER_URL;
    const boxName = process.env.BBX_BOX_NAME;
    if (!serverUrl) {
      console.error(`${label}: BBX_SERVER_URL is not set`);
      process.exit(1);
    }
    if (!boxName) {
      console.error(`${label}: BBX_BOX_NAME is not set`);
      process.exit(1);
    }
    const session = options.session ?? (await resolveChatSessionId());
    if (!session) {
      console.error(`${label}: no session — pass --session <id> or run inside a chat session (BBX_CHAT_SESSION_ID)`);
      process.exit(1);
    }
    const timeoutSeconds = options.timeout !== undefined ? Number(options.timeout) : 15;
    if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
      console.error(`${label}: invalid --timeout ${options.timeout}`);
      process.exit(1);
    }

    const timeoutMs = Math.round(timeoutSeconds * 1000);
    let status: number;
    let text: string;
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/${boxName}/api/chat/open/request`, {
        method: "POST",
        headers: loopbackHeaders(),
        body: JSON.stringify({ session, target: card, why: options.why, timeoutMs }),
        // The long-poll runs up to `timeoutMs` server-side; leave headroom so a
        // client-side abort never masquerades as the outcome.
        signal: AbortSignal.timeout(timeoutMs + 10_000),
      });
      status = res.status;
      text = await res.text();
    } catch (e) {
      console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (_e) {
      console.error(`error: server returned ${status}: ${text}`);
      process.exit(1);
    }
    const outcome = openOutcomeLine(status, parsed);
    if (outcome.ok) {
      console.log(outcome.line);
      return;
    }
    console.error(outcome.line);
    process.exit(1);
  });
