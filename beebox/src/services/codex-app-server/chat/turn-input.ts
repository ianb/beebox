/**
 * A parent turn's input in app-server's `UserInput` shape. Chat content goes
 * through the SDK path's image handling (images become temp files). The
 * preparation is part of the accepted turn: a loss ends it, and Stop cancels
 * the download and ends it at once.
 */

import { errorMessage } from "../../../shared/error-guards.js";
import type { ChatContentBlock } from "../../claude-chat-types.js";
import { materializeInput } from "../../codex-sdk-session/core.js";
import type { ParentTurn } from "./context.js";
import type { AppServerUserInput } from "./requests.js";

type CodexSdkInput = Awaited<ReturnType<typeof materializeInput>>["input"];

export function textInput(text: string): AppServerUserInput {
  return { type: "text", text, text_elements: [] };
}

function appServerInput(input: CodexSdkInput): AppServerUserInput[] {
  if (typeof input === "string") return [textInput(input)];
  return input.map((entry): AppServerUserInput => {
    switch (entry.type) {
      case "text":
        return textInput(entry.text);
      case "local_image":
        return { type: "localImage", path: entry.path };
    }
  });
}

export interface PreparedInput {
  input: AppServerUserInput[];
  cleanup(): Promise<void>;
}

function cleanupQuietly(cleanup: () => Promise<void>): void {
  cleanup().catch((error: unknown) => { console.warn(`[codex-app-chat] Removing an unused turn's images failed: ${errorMessage(error)}`); });
}

/**
 * The content as turn input; `"lost"` when the connection was lost first,
 * `"stopped"` when Stop was pressed first (the download is cancelled). Input
 * that finishes preparing after either is cleaned up at once. A preparation
 * failure (an image that cannot be fetched) throws.
 */
export function prepareTurnInput(content: ChatContentBlock[], turn: ParentTurn): Promise<PreparedInput | "lost" | "stopped"> {
  const controller = new AbortController();
  let settled = false;
  return new Promise((resolve, reject) => {
    const finish = (value: PreparedInput | "lost" | "stopped"): void => {
      if (settled) return;
      settled = true;
      turn.stopPreparing = null;
      resolve(value);
    };
    turn.stopPreparing = () => {
      controller.abort();
      finish("stopped");
    };
    void turn.ended.then(() => { finish("lost"); });
    materializeInput(content, controller.signal).then(
      (materialized) => {
        if (settled) cleanupQuietly(materialized.cleanup);
        else finish({ input: appServerInput(materialized.input), cleanup: materialized.cleanup });
      },
      (error: unknown) => {
        // A download the turn already gave up on fails by design.
        if (settled) return;
        settled = true;
        turn.stopPreparing = null;
        reject(error instanceof Error ? error : new TypeError(String(error)));
      },
    );
  });
}
