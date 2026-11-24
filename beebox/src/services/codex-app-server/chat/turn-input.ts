/**
 * A parent turn's input in app-server's `UserInput` shape. Chat content goes
 * through the SDK path's image handling (images become temp files); the
 * preparation races the turn's end, so a loss during an image download does
 * not leave the turn waiting on it.
 */

import { errorMessage } from "../../../shared/error-guards.js";
import type { ChatContentBlock } from "../../claude-chat-types.js";
import { materializeInput } from "../../codex-sdk-session/core.js";
import type { ParentTurnOutcome } from "./context.js";
import type { AppServerUserInput } from "./protocol.js";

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

/**
 * The content as turn input, or null when the turn ended first (the
 * connection was lost). Input that finishes preparing after that is cleaned
 * up at once. A preparation failure (an image that cannot be fetched) throws.
 */
export function prepareTurnInput(content: ChatContentBlock[], ended: Promise<ParentTurnOutcome>): Promise<PreparedInput | null> {
  let abandoned = false;
  return new Promise((resolve, reject) => {
    materializeInput(content).then(
      (materialized) => {
        if (!abandoned) {
          resolve({ input: appServerInput(materialized.input), cleanup: materialized.cleanup });
          return;
        }
        materialized.cleanup().catch((error: unknown) => { console.warn(`[codex-app-chat] Removing a lost turn's images failed: ${errorMessage(error)}`); });
      },
      (error: unknown) => { reject(error instanceof Error ? error : new TypeError(String(error))); },
    );
    void ended.then(() => { abandoned = true; resolve(null); });
  });
}
