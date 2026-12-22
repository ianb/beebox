import { useCallback, useEffect, useRef, useState } from "react";
import type { AddSelectionInput } from "../../../../lib/selection/position";
import {
  createNativeAddFigureSelectionCommand,
  createNativeAddSelectionCommand,
  nativeComposerCommandAcknowledgementFromDetail,
  postNativeComposerCommand,
  type NativeComposerCommandAcknowledgement,
} from "../../native-composer-command";

const ACK_EVENT = "beebox:native-composer-command-ack";
const ACK_TIMEOUT_MS = 15_000;
/** `ChatWebView.receiveComposerCommand`'s answer to a command it cannot decode. */
const UNREADABLE = "The native composer command was malformed.";

export function useNativeComposerCommands(enabled: boolean): {
  addSelection: (selection: AddSelectionInput) => void;
  error: string | null;
  dismissError: () => void;
} {
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(new Map<string, { timeout: number; figure: boolean }>());

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const shell = window;
    const receive = (acknowledgement: NativeComposerCommandAcknowledgement): void => {
      const command = pendingRef.current.get(acknowledgement.id);
      if (command === undefined) {
        return;
      }
      window.clearTimeout(command.timeout);
      pendingRef.current.delete(acknowledgement.id);
      if (!acknowledgement.accepted) {
        // An app that predates figure points cannot read the command at all, and says only that.
        setError(command.figure && acknowledgement.reason === UNREADABLE ? "Update the Bee Box app to point at a spot in a figure." : acknowledgement.reason);
      }
    };
    const drain = (): void => {
      const queue = shell.beeboxNativeComposerCommandAckQueue ?? [];
      shell.beeboxNativeComposerCommandAckQueue = [];
      for (const detail of queue) {
        const acknowledgement = nativeComposerCommandAcknowledgementFromDetail(detail);
        if (acknowledgement !== null) {
          receive(acknowledgement);
        }
      }
    };
    window.addEventListener(ACK_EVENT, drain);
    drain();
    const pending = pendingRef.current;
    return () => {
      window.removeEventListener(ACK_EVENT, drain);
      for (const { timeout } of pending.values()) {
        window.clearTimeout(timeout);
      }
      pending.clear();
    };
  }, [enabled]);

  const addSelection = useCallback((selection: AddSelectionInput): void => {
    const id = crypto.randomUUID();
    setError(null);
    const timeout = window.setTimeout(() => {
      pendingRef.current.delete(id);
      setError("The native composer did not confirm the selection. Add it again.");
    }, ACK_TIMEOUT_MS);
    const { figure } = selection;
    pendingRef.current.set(id, { timeout, figure: figure !== undefined });
    postNativeComposerCommand(window, figure === undefined ? createNativeAddSelectionCommand(id, selection) : createNativeAddFigureSelectionCommand(id, { ...selection, figure }));
  }, []);

  const dismissError = useCallback((): void => {
    setError(null);
  }, []);

  return { addSelection, error, dismissError };
}
