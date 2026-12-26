/**
 * Which added OpenRouter models the box can run right now — the server's answer,
 * published by the model-state hook (`use-chat-model.ts`) whenever it reads
 * chat status, and consumed by the model picker and chip labels. Module-level
 * rather than a prop chain: availability is box state, not per-component
 * state, and the picker is five components deep from the hook (same shape as
 * toast-store).
 */

import { useSyncExternalStore } from "react";
import type { AddedModel } from "@shared/chat-models.js";

interface ModelAvailability {
  /** Added OpenRouter models, empty when the box has no usable key. */
  addedModels: readonly AddedModel[];
}

let current: ModelAvailability = { addedModels: [] };
const listeners = new Set<() => void>();

function sameAdded(a: readonly AddedModel[], b: readonly AddedModel[]): boolean {
  return a.length === b.length && a.every((m, i) => {
    const other = b.at(i);
    return other !== undefined && m.id === other.id && m.label === other.label;
  });
}

export function setModelAvailability(next: ModelAvailability): void {
  // Keep the old object when nothing changed: `useSyncExternalStore` compares
  // snapshots by identity, and a fresh object per status read re-renders every
  // subscriber for nothing.
  if (sameAdded(next.addedModels, current.addedModels)) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAddedModels(): readonly AddedModel[] {
  return useSyncExternalStore(subscribe, () => current.addedModels);
}
