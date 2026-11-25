/**
 * Drive one Codex app-server chat run against the in-process fake connection
 * and read what it published as one line per message.
 */

import type { Test } from "tap";
import { eventually } from "@ianbicking/tap-check/check";
import { createCodexAppChatBackend } from "../../../../src/services/codex-app-server/chat/backend.js";
import type * as Backend from "../../../../src/services/codex-app-server/chat/backend.js";
import type { ChatBackendRun } from "../../../../src/services/claude-chat-types.js";
import type { ChatMessage, ChatMessageContent } from "../../../../src/core/chat/message-types.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { fakeConnector, type FakeAnswer, type FakeConnection } from "./fake-connection.js";
import { threadResponse, turnResponse, type Frame } from "./frames.js";

export const PARENT = "thr-parent";

/** Answers every request the backend makes: thread ids from the request, turn ids `turn-1`, `turn-2`, … */
export function defaultAnswers(overrides?: Record<string, (params: Record<string, unknown>) => FakeAnswer>) {
  let turns = 0;
  return (operation: string, params: Record<string, unknown>): FakeAnswer => {
    const override = overrides?.[operation];
    if (override !== undefined) return override(params);
    switch (operation) {
      case "thread/start":
        return { result: threadResponse(PARENT) };
      case "thread/resume":
        return { result: threadResponse(String(params["threadId"])) };
      case "turn/start":
        turns += 1;
        return { result: turnResponse(`turn-${String(turns)}`) };
      default:
        return { result: {} };
    }
  };
}

function contentLine(block: ChatMessageContent): string {
  if (block.type === "text") return block.text ?? "";
  if (block.type === "tool_use") return `tool ${block.name ?? ""} ${JSON.stringify(block.input)}`;
  return block.type;
}

/** One line per published message. */
export function line(message: ChatMessage): string {
  switch (message.type) {
    case "system":
      return `init ${message.session_id}`;
    case "user":
      return `user ${message.message.content.map(contentLine).join(" | ")}`;
    case "assistant":
      return `assistant ${message.message.content.map(contentLine).join(" | ")}`;
    case "result":
      return `result ${message.subtype} error=${String(message.is_error)}${message.phase === undefined ? "" : ` phase=${message.phase}`}${message.result === undefined ? "" : `: ${message.result}`}`;
    case "task": {
      const { phase, taskId, status, summary, description, wake } = message.task;
      return `task ${phase} ${taskId}${status === undefined ? "" : ` ${status}`} "${description ?? ""}"${summary === undefined ? "" : ` (${summary})`}${wake === true ? " wake" : ""}`;
    }
    case "task-level":
      return `level [${message.tasks.map((task) => task.taskId).join(", ")}]`;
    case "stream_event":
    case "unknown":
      return message.type;
  }
}

export interface ChatHarness {
  box: TmpBox;
  run: ChatBackendRun;
  connection: FakeConnection;
  /** Lines published so far. */
  lines: string[];
  /** Whether the run read closed when each line was published. */
  closedAt: boolean[];
  /** Resolves when `messages` ends. */
  ended: Promise<void>;
  send(text: string): void;
  emit(...frames: Frame[]): void;
  /** Wait until `count` lines have been published. */
  waitForLines(count: number): Promise<void>;
}

export async function startChat(
  t: Test,
  options: {
    answer?: (operation: string, params: Record<string, unknown>) => FakeAnswer;
    resumeSessionId?: string;
    box?: TmpBox;
    now?: () => number;
    controlTimeoutMs?: number;
    /** A backend factory to use instead of the real one (`backendWithCleanup`). */
    create?: typeof createCodexAppChatBackend;
  },
): Promise<ChatHarness> {
  const box = options.box ?? await makeTmpBox();
  if (options.box === undefined) t.teardown(() => box.cleanup());
  const { connect, connections } = fakeConnector(options.answer ?? defaultAnswers());
  let ids = 0;
  const backend = (options.create ?? createCodexAppChatBackend)({
    connect,
    ensurePlugin: async () => {},
    newId: () => { ids += 1; return `msg-${String(ids)}`; },
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.controlTimeoutMs === undefined ? {} : { controlTimeoutMs: options.controlTimeoutMs }),
  });
  const run = backend.start({
    cwd: box.root,
    systemPrompt: "Be brief.",
    model: "gpt-test",
    env: { CODEX_HOME: process.env["CODEX_HOME"] },
    ...(options.resumeSessionId === undefined ? {} : { resumeSessionId: options.resumeSessionId }),
  });
  t.teardown(() => run.abort());
  const lines: string[] = [];
  const closedAt: boolean[] = [];
  const ended = (async () => {
    for await (const message of run.messages) {
      if (!("provider" in message)) throw new TypeError("the Codex backend published an SDK message");
      lines.push(line(message.message));
      closedAt.push(run.closed);
    }
  })();
  const connection = await eventually(() => connections[0], { label: "connection opened" });
  return {
    box, run, connection, lines, closedAt, ended,
    send: (text) => { run.send([{ type: "text", text }]); },
    emit: (...frames) => { for (const frame of frames) connection.emit(frame.method, frame.params); },
    waitForLines: async (count) => { await eventually(() => lines.length >= count, { label: `${String(count)} lines published` }); },
  };
}

/**
 * The backend with each turn's input cleanup replaced by `cleanup`: a test
 * holds it (the turn's result is out, its cleanup is not) or makes it fail.
 */
export async function backendWithCleanup(t: Test, cleanup: () => Promise<void>): Promise<typeof createCodexAppChatBackend> {
  const actual = await import("../../../../src/services/codex-sdk-session/core.js");
  const mocked = await t.mockImport<typeof Backend>("../../../../src/services/codex-app-server/chat/backend.ts", {
    "../../../../src/services/codex-sdk-session/core.ts": {
      ...actual,
      materializeInput: async (...args: Parameters<typeof actual.materializeInput>) => {
        const materialized = await actual.materializeInput(...args);
        return { input: materialized.input, cleanup: async () => { await cleanup(); await materialized.cleanup(); } };
      },
    },
  });
  return mocked.createCodexAppChatBackend;
}
