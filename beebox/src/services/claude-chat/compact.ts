/**
 * Has Claude Code compact a session it resumes, and nothing else.
 *
 * It starts the process itself because the caller must know when that process
 * is gone, and the SDK does not say: `Query.close()` waits two seconds before it
 * signals the process, and stops waiting for the exit about then too (0.3.357).
 */

import { spawn, type ChildProcess } from "node:child_process";
import type { query as sdkQuery, Options, SDKMessage, SpawnedProcess, SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import { errorMessage } from "../../shared/error-guards.js";
import type { ChatCompaction, CompactionOutcome } from "../claude-chat-types.js";

/** Claude Code exits about half a second after SIGTERM. */
const KILL_AFTER_MS = 3_000;

function outcomeOf(msg: SDKMessage): CompactionOutcome | null {
  if (msg.type === "system" && msg.subtype === "compact_boundary") {
    return { kind: "compacted", beforeTokens: msg.compact_metadata.pre_tokens, afterTokens: msg.compact_metadata.post_tokens ?? null };
  }
  if (msg.type !== "result") return null;
  return { kind: "not-compacted", detail: msg.subtype === "success" ? msg.result : msg.errors.join("; ") };
}

export function startCompaction({ query, options }: { query: typeof sdkQuery; options: Options }): ChatCompaction {
  let markExited = (): void => {};
  const exited = new Promise<void>((resolve) => { markExited = resolve; });
  let child: ChildProcess | null = null;
  let stopping = false;

  const terminate = (process: ChildProcess): void => {
    process.kill("SIGTERM");
    const timer = setTimeout(() => { process.kill("SIGKILL"); }, KILL_AFTER_MS);
    void exited.then(() => { clearTimeout(timer); });
  };

  const spawnClaudeCodeProcess = ({ command, args, cwd, env, signal }: SpawnOptions): SpawnedProcess => {
    const started = spawn(command, args, { cwd, env, signal, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    started.once("exit", markExited);
    // A process that never started has no pid and no exit. The SDK reports the error.
    started.once("error", () => { if (started.pid === undefined) markExited(); });
    child = started;
    if (stopping) terminate(started);
    return started;
  };

  const run = async (): Promise<CompactionOutcome> => {
    let outcome: CompactionOutcome = { kind: "not-compacted", detail: "the run ended with no result" };
    try {
      for await (const msg of query({ prompt: "/compact", options: { ...options, spawnClaudeCodeProcess } })) {
        if (outcome.kind !== "compacted") outcome = outcomeOf(msg) ?? outcome;
      }
    } catch (e) {
      // A stopped process ends the messages with an error too.
      if (outcome.kind !== "compacted") outcome = { kind: "not-compacted", detail: errorMessage(e) };
    }
    if (child !== null) await exited;
    return outcome;
  };

  return {
    finished: run(),
    stop(): void {
      if (stopping) return;
      stopping = true;
      if (child !== null) terminate(child);
    },
  };
}
