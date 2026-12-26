/**
 * The chat's model and feature state — split out of `InteractiveChat-hooks.ts`
 * to keep that file under the line cap when the model half grew a second
 * level (this chat's pick vs the box default; see
 * `plan:model-engine-policy`).
 */

import { errorMessage } from "@shared/error-guards";
import { useState, useEffect, useRef, useCallback, type SetStateAction } from "react";
import {
  getChatStatus,
  setChatModel,
  setDefaultChatModel,
  getChatFeatures,
  getNewChatFeatures,
} from "../../../../api";
import type { ChatStatus } from "../../../../api-chat";
import { type ModelMarker } from "../../InteractiveChat-helpers";
import { chatModelLabel, parseChatAgentEngine, type ChatAgentEngine } from "@shared/chat-models.js";
import { toastError } from "../../../ui/toast-store";
import { setModelAvailability, useAddedModels } from "./model-availability-store";

/**
 * Persisted model selection + chat-feature flags (prose, strip, …), with
 * the ephemeral model-switch markers shown in the stream. Server state is
 * read on mount; feature changes are optimistic and reconciled by the SSE
 * `chat-features-changed` handler in the parent.
 */
export function useChatModelFeatures(opts: {
  conversationKey?: string;
  sessionId: string | null;
  groupCount: number;
  contextDir: string | null;
  /**
   * The engine and model this chat was started with, before it exists. The
   * server cannot report them — a chat with no id resolves to the box's own
   * defaults — so they are overlaid here, or the picker would show the box's
   * answer while the first send carried a different one.
   */
  startEngine?: string | undefined;
  startModel?: string | undefined;
}) {
  const { sessionId, groupCount, contextDir, startEngine, startModel } = opts;
  // This chat's OWN pick; `null` means it follows the box default. The
  // effective model is `modelInForce` — the two differ for a follower.
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const addedModels = useAddedModels();
  const [modelInForce, setModelInForce] = useState<string | null>(null);
  const [boxDefault, setBoxDefault] = useState<string | null>(null);
  // Which engines a NEW chat may be started on, and the box's own default —
  // read with the rest of the model state so the picker never re-derives them.
  const [enabledEngines, setEnabledEngines] = useState<ChatAgentEngine[]>([]);
  const [boxEngine, setBoxEngine] = useState<ChatAgentEngine | null>(null);
  const [agentEngine, setAgentEngine] = useState<ChatAgentEngine | null>(null);
  const [modelMarkers, setModelMarkers] = useState<ModelMarker[]>([]);
  const { chatFeatures, setChatFeatures, clearChatFeatures, resyncChatFeatures } = useChatFeatures(sessionId);
  const conversationKey = opts.conversationKey ?? sessionId ?? contextDir;
  const resetConversation = useCallback(() => { setModelMarkers([]); clearChatFeatures(); setSelectedModel(null); setModelInForce(null); }, [clearChatFeatures]);
  const { modelRequestIdRef, scopeGenerationRef } = useModelConversationScope(conversationKey, { sessionId, reset: resetConversation });

  useEffect(() => {
    if (sessionId !== null) return;
    let current = true;
    getNewChatFeatures({ contextDir })
      .then((features) => {
        if (current) setChatFeatures(features);
      })
      .catch((error: unknown) => {
        console.warn(`[chatfsm] get new-chat features failed: ${errorMessage(error)}`);
      });
    return () => { current = false; };
  }, [sessionId, contextDir, setChatFeatures]);

  /** Every model-state read lands the same way, whichever path asked. */
  const applyStatus = useCallback((status: ChatStatus) => {
    setSelectedModel(status.source === "explicit" ? status.model : null);
    setModelInForce(status.model);
    setBoxDefault(status.boxDefault);
    setAgentEngine(status.engine);
    setEnabledEngines(status.enabledEngines);
    setBoxEngine(status.boxEngine);
    setModelAvailability({ addedModels: status.addedModels });
  }, []);

  /**
   * Re-read the model state. Called on mount and whenever the model panel
   * opens: the box default can change from another tab or the admin page, and
   * nothing pushes that here — an open chat would otherwise keep showing the
   * default it read when it loaded.
   */
  const refreshModelStatus = useCallback(async () => {
    const generation = scopeGenerationRef.current;
    const status = await getChatStatus({ sessionId });
    if (generation !== scopeGenerationRef.current) return;
    applyStatus(status);
  }, [sessionId, scopeGenerationRef, applyStatus]);

  // For a fresh chat, status reports the box's configured engine and default.
  useEffect(() => {
    let current = true;
    setAgentEngine(null);
    getChatStatus({ sessionId })
      .then((status) => {
        if (!current) return;
        applyStatus(status);
      })
      .catch((e: unknown) => {
        console.warn(`[chatfsm] get-status (model) failed: ${errorMessage(e)}`);
      });
    return () => { current = false; };
  }, [sessionId, applyStatus]);

  // Generation counter so an out-of-order completion (an older select
  // resolving after a newer one) cannot clobber state a later request set.
  const handleSelectModel = useCallback((model: string | null) => {
    if (model === selectedModel) return;
    const previous = selectedModel;
    if (agentEngine === null) return;
    const label = chatModelLabel(agentEngine, { model, added: addedModels }) ?? "default";
    const markerId = `model-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const requestId = ++modelRequestIdRef.current;
    setModelMarkers((markers) => [
      ...markers,
      { id: markerId, label: `Switched to ${label}`, afterGroupCount: groupCount },
    ]);
    setSelectedModel(model);
    setModelInForce(model ?? boxDefault);
    if (sessionId) {
      setChatModel({ sessionId, model })
        .then((res) => {
          if (modelRequestIdRef.current !== requestId) return;
          // Re-sync UI to whatever the server actually persisted, in case a
          // race / bug means the request landed differently than expected.
          setSelectedModel(res.model);
          setModelInForce(res.model ?? boxDefault);
        })
        .catch((e: unknown) => {
          const msg = errorMessage(e);
          console.warn(`[chatfsm] set-model error: ${msg}`);
          toastError("Failed to switch model", { cause: e });
          setModelMarkers((markers) => markers.filter((m) => m.id !== markerId));
          if (modelRequestIdRef.current !== requestId) return;
          // Roll back the optimistic selection — but only when no newer
          // selection has since taken over, so a stale rejection can't
          // clobber a selection made after it.
          setSelectedModel(previous);
          setModelInForce(previous ?? boxDefault);
        });
    }
  }, [selectedModel, boxDefault, groupCount, sessionId, agentEngine, modelRequestIdRef, addedModels]);

  /**
   * Pin the box default. Deliberately does not touch this chat: a follower
   * shows the new default immediately (nothing of its own is running yet) but
   * a live chat keeps the model its subprocess started with until it restarts,
   * which is what the server reports back.
   */
  const handlePinModel = useCallback((model: string | null) => {
    setBoxDefault(model);
    setDefaultChatModel({ model })
      .then(async (res) => {
        if (res.commitWarning !== null) console.warn(`[chatfsm] set-default-model: ${res.commitWarning}`);
        await refreshModelStatus();
      })
      .catch((e: unknown) => {
        console.warn(`[chatfsm] set-default-model failed: ${errorMessage(e)}`);
        toastError("Failed to set the box default model", { cause: e });
        // No event corrects a rejected write, so re-read rather than leaving
        // the optimistic value standing.
        void refreshModelStatus().catch(() => {});
      });
  }, [refreshModelStatus]);

  const handleOpenModelPanel = useCallback(() => {
    void refreshModelStatus().catch((e: unknown) => {
      console.warn(`[chatfsm] model-status refresh failed: ${errorMessage(e)}`);
    });
  }, [refreshModelStatus]);

  // A pending choice only applies while the chat has no id; once it has one,
  // the server is authoritative for both.
  const pending = sessionId === null;
  const effectiveEngine = pending && startEngine !== undefined
    ? parseChatAgentEngine(startEngine) ?? agentEngine
    : agentEngine;
  const effectiveSelected = pending && startModel !== undefined ? startModel : selectedModel;

  return {
    agentEngine: effectiveEngine,
    selectedModel: effectiveSelected,
    modelInForce: pending && startModel !== undefined ? startModel : modelInForce,
    boxDefault,
    enabledEngines,
    boxEngine,
    handlePinModel, handleOpenModelPanel,
    modelMarkers, chatFeatures, setChatFeatures, resyncChatFeatures,
    handleSelectModel,
  };
}


function useModelConversationScope(key: string | null, { sessionId, reset }: { sessionId: string | null; reset: () => void }) {
  const modelRequestIdRef = useRef(0);
  const scopeGenerationRef = useRef(0);
  useEffect(() => {
    scopeGenerationRef.current++;
    modelRequestIdRef.current++;
  }, [key, sessionId]);
  useEffect(reset, [key, reset]);
  return { modelRequestIdRef, scopeGenerationRef };
}

/**
 * The chat's settings, read when it opens and pushed on each change. Each read
 * and each change takes the next number when it starts, and a read lands only
 * if nothing that started later has landed.
 */
function useChatFeatures(sessionId: string | null) {
  const [chatFeatures, setChatFeatures] = useState<Record<string, string>>({});
  const orderRef = useRef({ last: 0, applied: 0 });
  /** Apply a push or the person's own change; it outranks every read in flight. */
  const changeChatFeatures = useCallback((next: SetStateAction<Record<string, string>>) => {
    const order = orderRef.current;
    order.applied = ++order.last;
    setChatFeatures(next);
  }, []);
  /** Empty them for another conversation. Not a change: the new conversation's read is already in flight and must land. */
  const clearChatFeatures = useCallback(() => { setChatFeatures({}); }, []);
  /** Read them again. A `chat-features-changed` push sent while the socket was down is not replayed, so each connect calls this. */
  const resyncChatFeatures = useCallback(() => {
    if (!sessionId) return;
    const order = orderRef.current;
    const read = ++order.last;
    getChatFeatures({ sessionId })
      .then((res) => {
        if (read < order.applied) return;
        order.applied = read;
        setChatFeatures(res.features);
      })
      .catch((e: unknown) => {
        console.warn(`[chatfsm] get-features failed: ${errorMessage(e)}`);
      });
  }, [sessionId]);
  useEffect(() => {
    resyncChatFeatures();
    const order = orderRef.current;
    // Another conversation's reads must not land in this one.
    return () => { order.applied = ++order.last; };
  }, [resyncChatFeatures]);
  return { chatFeatures, setChatFeatures: changeChatFeatures, clearChatFeatures, resyncChatFeatures };
}
