/**
 * Shared types for the Claude chat backend — the narrow interface the chat
 * session drives (start a run, push user content, iterate messages, interrupt
 * or close) plus the content blocks and start options.
 *
 * Kept in a leaf module so the real implementation (`claude-chat.ts`) and the
 * fake (`claude-chat-fake.ts`) can both depend on it without forming a value
 * cycle. `claude-chat.ts` re-exports everything here so the public surface
 * stays a single module.
 */

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEngine } from "../core/box/config.js";
import type { ChatMessage } from "../core/chat/message-types.js";

/** A provider-normalized event emitted by a non-Claude chat backend. */
export interface NativeChatBackendMessage {
  provider: "codex" | "pi";
  message: ChatMessage;
}

export type ChatBackendMessage = SDKMessage | NativeChatBackendMessage;

/** Per-message options for `ChatBackendRun.send()`. */
export interface ChatBackendSendOptions {
  clientComposed?: boolean | undefined;
}

/** Content blocks accepted by `ChatBackendRun.send()`. */
export type ChatContentBlock =
  | { type: "text"; text: string }
  | {
      type: "image";
      source: {
        type: "base64" | "url";
        media_type?: string;
        data?: string;
        url?: string;
      };
    };

export interface ChatBackendStartOptions {
  /** Native harness selected for this chat's complete lifetime. */
  engine?: AgentEngine;
  /** Working directory for the underlying SDK subprocess. */
  cwd: string;
  /**
   * Extra directories the agent can read/write beyond `cwd`. Equivalent to
   * the Claude CLI's `--add-dir`. Landmark sessions set `cwd` to the landmark
   * dir and add the box root here. Codex box turns run with full access because
   * its narrower sandbox force-mounts `.git` read-only, so the field is
   * intentionally redundant for that provider.
   */
  additionalDirectories?: string[] | undefined;
  /**
   * The box root, when `cwd` is a landmark directory below it. The host
   * isolation settings exclude instruction files above the box root; computed
   * from `cwd` instead, they would also exclude the box's own root file and
   * rules. Omit when `cwd` is the box root.
   */
  boxRoot?: string | undefined;
  /** Appended to the `claude_code` system-prompt preset. */
  systemPrompt: string;
  /**
   * The box's root instructions (`core/agent/box-instructions.ts`), put before
   * `systemPrompt`. Claude only; absent, Claude Code loads the file itself. The
   * other backends expand it on their own.
   */
  boxInstructions?: string | undefined;
  /** If set, resumes the given SDK session; otherwise a fresh session. */
  resumeSessionId?: string | undefined;
  /**
   * Start a *fresh* conversation under this exact session id (the SDK's
   * `sessionId` option / the CLI's `--session-id`), instead of letting the
   * harness auto-generate one. Set for a chat whose id was coined by the
   * client and reserved before its first message
   * (`core/chat/session/reserve.ts`), which is what lets capture and the
   * composer address one chat that does not exist yet.
   *
   * Mutually exclusive with `resumeSessionId` — a coined id names a
   * conversation with no transcript, so there is nothing to resume, and the
   * harness rejects an id that already has one ("Session ID … is already in
   * use"). Claude only: Codex assigns its own thread id, so a coined session
   * never reaches that backend (the reservation refuses a non-Claude box).
   */
  coinedSessionId?: string | undefined;
  /** Pin to a specific model; omit for SDK default. */
  model?: string | undefined;
  /**
   * The built-in tools available to the session (the SDK's `tools` option).
   * Omit for a box's usual set (`core/agent/box-session-settings.ts`). This is availability, not
   * permission: `allowedTools` only pre-approves permission prompts, which
   * `bypassPermissions` never raises, so it would not restrict anything. Box
   * chat sessions leave this unset; the chat reviewer passes none.
   */
  tools?: string[] | undefined;
  /**
   * If true, the SDK emits `stream_event` (`SDKPartialAssistantMessage`)
   * messages as the model streams its response. Off by default to keep
   * the message rate low.
   */
  includePartialMessages?: boolean | undefined;
  /** Subprocess env. Keys with undefined values are dropped. */
  env: Record<string, string | undefined>;
}

export interface ChatBackendRun {
  /**
   * Push a user message into the running query. `clientComposed` marks a turn
   * built from text the user did not type (see `ChatSendInput.clientComposed`).
   */
  send(content: ChatContentBlock[], options?: ChatBackendSendOptions): void;
  /** Async iterable of SDK message events. Iterate exactly once per run. */
  messages: AsyncIterable<ChatBackendMessage>;
  /** Interrupt the in-progress turn, if any. */
  interrupt(): Promise<void>;
  /**
   * End the conversation gracefully — the messages iterator will return.
   * Idempotent.
   */
  close(): Promise<void>;
  /**
   * End the backend process now, background tasks included. `close()` only ends
   * input: a Claude run then keeps going until its tasks finish, on a control
   * channel that can no longer answer it. Idempotent.
   */
  abort(): Promise<void>;
  /** True after the messages iterator has returned (close or end-of-query). */
  closed: boolean;
}

/** `detail` says why, for the log. */
export type CompactionOutcome =
  | { kind: "compacted"; beforeTokens: number; afterTokens: number | null }
  | { kind: "not-compacted"; detail: string };

/** One compaction of a resumed session, in a process of its own. */
export interface ChatCompaction {
  /** Settles only once the process has exited, so the session is free again. Never rejects. */
  finished: Promise<CompactionOutcome>;
  /** End it early. The session is left as it was, or compacted. Idempotent. */
  stop(): void;
}

export interface ChatBackend {
  /**
   * True only for the real SDK-backed implementation, whose `start()` spawns a
   * Claude Code subprocess and therefore needs an active Claude login. The chat
   * session runs its auth preflight only when this is set, so fakes (which
   * never touch the SDK) skip it. Absent/`false` on every fake.
   */
  requiresClaudeAuth?: boolean | undefined;
  /** True only for the real Codex SDK backend; fakes skip Codex auth probes. */
  requiresCodexAuth?: boolean | undefined;
  start(opts: ChatBackendStartOptions): ChatBackendRun;
  /**
   * Pre-warm a Claude subprocess against `opts` so the next `start()` with
   * compatible options skips spawn + initialize latency. Compatibility means:
   * same `cwd`, same `systemPrompt`, no `resumeSessionId`,
   * and matching `includePartialMessages`/`model`. The warm slot is
   * single-use; the backend re-warms automatically after consumption.
   *
   * Idempotent (only one slot is held at a time). Optional — fakes don't
   * have to implement it.
   */
  prewarm?(opts: ChatBackendStartOptions): Promise<void>;
  /**
   * Load what `start()` needs, so `start()` can stay synchronous and throw its
   * own failures directly. A caller awaits it before the first `start()` for
   * that engine. Optional — fakes have nothing to load.
   */
  load?(engine: AgentEngine | undefined): Promise<void>;
  /**
   * Shorten what the model holds of a session no run has open; its transcript
   * keeps every message. Claude only. Optional — absent means it cannot.
   */
  compact?(opts: ChatBackendStartOptions, sessionId: string): ChatCompaction;
  /**
   * Close the held warm slot, if any, and abandon any in-flight warm-up: if a
   * `startup()` is still resolving, its eventual `WarmQuery` must NOT be
   * installed — it's closed the moment it lands (via an epoch check). Until
   * that abandoned warm-up settles, `hasWarm()` still reports true, so no
   * overlapping warm-up gets spawned; the backend ends up cold either way.
   *
   * Idempotent and cheap when there's nothing to close. Optional — fakes and
   * backends without a warm pool don't have to implement it.
   */
  /**
   * Close the warm subprocess held for one chat (a coined session id), if any.
   * Called when that chat's reservation expires — otherwise an abandoned chat's
   * subprocess would hold one of the very few warm slots until the whole box
   * went idle.
   */
  closeWarmFor?(sessionId: string): void;

  /**
   * Drop every warm slot and abort any warm-up still in flight. Resolves once
   * those warm-ups have settled, so a caller tearing down the box (server
   * shutdown) does not leave a subprocess starting in a directory it is about
   * to remove. Never rejects.
   */
  closeWarm?(): Promise<void>;
  /**
   * Whether a warm slot is currently held OR a warm-up is in flight. Callers
   * use this to avoid stampeding re-`prewarm()` calls when the backend is
   * already warm or warming. Optional — absent means "no warm pool".
   */
  hasWarm?(): boolean;
}
