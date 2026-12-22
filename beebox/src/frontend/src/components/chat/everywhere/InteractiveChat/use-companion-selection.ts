import { useConversationSelectionSink } from "../card-context/context";
import { useCallback, useEffect, useRef, useState } from "react";
import { trpcClient } from "../../../../lib/trpc/client";
import { countWords, lastWords } from "../../../../lib/selection/serialize";
import type { AddSelectionInput } from "../../../../lib/selection/position";
import type { useChatSelections } from "./selections";
import type { useChatVoice } from "./voice";
import { useNativeComposerCommands } from "./use-native-composer-commands";

export function useCompanionSelection(
  {
    nativeComposer,
    selections,
    voice,
  }: {
    nativeComposer: boolean;
    selections: ReturnType<typeof useChatSelections>;
    voice: ReturnType<typeof useChatVoice>;
  },
): {
  handleAddSelection: (selection: AddSelectionInput) => void;
  /** Why the last selection, or the figure state behind it, was not kept. */
  selectionError: string | null;
  dismissSelectionError: () => void;
} {
  const {
    addSelection: addNativeSelection,
    error: nativeCommandError,
    dismissError: dismissNativeCommandError,
  } = useNativeComposerCommands(nativeComposer);
  const transcriptRef = useRef("");
  const transcribingRef = useRef(false);
  useEffect(() => {
    transcriptRef.current = voice.transcription.transcript;
    transcribingRef.current = voice.isTranscribing;
  });
  // Depend on the stable `addSelection` callback, NOT the whole `selections`
  // object — useChatSelections returns a fresh object literal every render, so
  // depending on it would rebuild this handler each render and defeat the
  // memoized companion pane (which takes this as a prop).
  const { addSelection } = selections;
  const [saveError, setSaveError] = useState<string | null>(null);
  const handleAddSelection = useCallback(({ save, ...selection }: AddSelectionInput) => {
    // The point is attached at once, naming the file; the state is saved behind it.
    if (save !== undefined) {
      setSaveError(null);
      trpcClient.figurePoint.save.mutate(save).catch((error: unknown) => {
        console.warn("The figure's state was not saved", error);
        setSaveError("The figure's state could not be saved, so the point is attached without a picture of that moment.");
      });
    }
    if (nativeComposer) {
      addNativeSelection(selection);
      return;
    }
    if (!transcribingRef.current) {
      addSelection(selection, { anchor: null, spokenWords: null });
      return;
    }
    const transcript = transcriptRef.current;
    addSelection(selection, {
      anchor: lastWords(transcript, 8),
      spokenWords: countWords(transcript),
    });
  }, [addNativeSelection, nativeComposer, addSelection]);
  useConversationSelectionSink(handleAddSelection);
  return {
    handleAddSelection,
    selectionError: nativeCommandError ?? saveError,
    dismissSelectionError: () => { dismissNativeCommandError(); setSaveError(null); },
  };
}
