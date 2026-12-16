/**
 * Copy on a composition's read view (`plan:composition-copy-and-accept-all`,
 * Track 4). Copy gives the publishing copy: the agent's words as plain text.
 * An open gap, note, check, or suggested edit blocks it, and Copy then lists what is left,
 * each with its way through. Nothing here accepts the agent's words: that
 * stays a separate act in the editor (boxholder decision, 2026-11-16, so
 * publishing never pushes a person to pass the agent's words off as theirs).
 * So a suggested edit offers only "Keep as written" here; making the change
 * is done in the editor (`plan:composition-suggested-edits`).
 * One `Copy…` button opens a panel; the labelled draft copy is in it in every state.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { controlAddress } from "@shared/ui-scan/control-address";
import { draftCopy, publishingCopy, type BlockerKind, type OpenMark } from "@shared/composition/marks/copy";
import type { ResolveRequest } from "@shared/composition/marks/resolve";
import { errorMessage } from "@shared/error-guards";
import { trpcClient } from "../../lib/trpc/client";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { MenuItem } from "../ui/menu-item";
import { Popover } from "../ui/Popover";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { toastError } from "../ui/toast-store";

/** An open mark the editor should select when it opens; its words guard against a mark the agent added before it meanwhile. */
export type MarkTarget = Pick<OpenMark, "index" | "kind" | "words">;

type Blocker = OpenMark & { kind: BlockerKind };

const CHANGED = "The composition just changed. Look again.";

type ResolveResult = Awaited<ReturnType<typeof trpcClient.card.resolveComposition.mutate>>;

/** What the person reads after a resolve action; `null` when it worked and the list updates itself. */
export function resultMessage(result: ResolveResult): string | null {
  switch (result.status) {
    case "resolved": return result.commitWarning;
    case "conflict": return result.committedEdits === null ? CHANGED : "Your edits were committed; nothing else changed. Look again.";
    case "problem": return CHANGED;
    case "nothing": return "There is nothing left of that kind.";
    case "refused": return "That could not be changed here. Use Go to it and edit it.";
    case "commit-failed": return "Committing your edits failed, so nothing was changed.";
  }
}

async function runResolve({ cardPath, regionText, request }: { cardPath: string; regionText: string; request: ResolveRequest }): Promise<string | null> {
  const read = await trpcClient.card.readComposition.query({ path: cardPath });
  // The person decided on the text on screen; a newer text on disk is a different decision.
  if (!("text" in read) || read.text !== regionText) return CHANGED;
  return resultMessage(await trpcClient.card.resolveComposition.mutate({ path: cardPath, baseRegionHash: read.regionHash, request }));
}

function describe(blocker: Blocker): string {
  const words = blocker.words === "" ? "(no words yet)" : `“${blocker.words}”`;
  switch (blocker.kind) {
    case "gap": return `A gap: ${words}. Write it, or remove the gap.`;
    case "note": return `A note from the agent: ${words}`;
    case "check": return `The agent asked about ${words}${blocker.note === null ? "" : `: ${blocker.note}`}`;
    case "edit": {
      const change = blocker.with === null ? `cutting ${words}` : `changing ${words} to “${blocker.with}”`;
      return `The agent suggests ${change}${blocker.note === null || blocker.note === "" ? "" : `: ${blocker.note}`}. Go to it to make the change.`;
    }
  }
}

function rowAction(blocker: Blocker): { label: string; request: ResolveRequest } | null {
  switch (blocker.kind) {
    case "gap": return null;
    case "note": return { label: "Remove note", request: { action: "remove-note", index: blocker.index } };
    case "check": return { label: "Keep as written", request: { action: "keep-check", index: blocker.index } };
    case "edit": return { label: "Keep as written", request: { action: "keep-edit", index: blocker.index } };
  }
}

interface ResolveListProps {
  blockers: Blocker[];
  cardPath: string;
  regionText: string;
  instance: string;
  /** `null` when there is no editor to go to. */
  onGoTo: ((target: MarkTarget) => void) | null;
}

/** A group of menu rows framed as one list, so what can be pressed stands apart from the instructions around it. */
const ROWS = "flex flex-col overflow-hidden rounded-md border border-warm-200 divide-y divide-warm-200";

/** An action's name: the primary ink (the Edit button's) marks it as something to press. */
function Action({ children }: { children: string }): ReactNode {
  return <span className="font-medium text-primary-dark">{children}</span>;
}

/** A menu row: what it does, and a muted line saying what that means. */
function Option({ title, hint }: { title: string; hint: string }): ReactNode {
  return (
    <span className="block">
      <span className="block"><Action>{title}</Action></span>
      <span className="block text-xs text-warm-500">{hint}</span>
    </span>
  );
}

function ResolveList({ blockers, cardPath, regionText, instance, onGoTo }: ResolveListProps): ReactNode {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const run = async (request: ResolveRequest) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await runResolve({ cardPath, regionText, request }));
    } catch (error) {
      console.error(`Composition: resolving ${request.action} in ${cardPath} failed:`, error);
      setMessage(`That did not work: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const count = (kind: BlockerKind) => blockers.filter((b) => b.kind === kind).length;
  return (
    <Stack gap="xs">
      <Text as="p" size="sm" weight="semibold">{`Before you publish: ${String(blockers.length)} ${blockers.length === 1 ? "thing" : "things"} to resolve`}</Text>
      {blockers.map((blocker) => {
        const action = rowAction(blocker);
        return (
          <Stack key={blocker.index} gap="xs">
            <Text as="p" size="sm" tone="muted">{describe(blocker)}</Text>
            <div className={ROWS}>
              {onGoTo === null ? null : (
                <MenuItem id={controlAddress(`bbx-composition-goto-${String(blocker.index)}`, instance)} disabled={busy} onClick={() => onGoTo({ index: blocker.index, kind: blocker.kind, words: blocker.words })}><Action>Go to it</Action></MenuItem>
              )}
              {action === null ? null : (
                <MenuItem id={controlAddress(`bbx-composition-resolve-${String(blocker.index)}`, instance)} disabled={busy} onClick={() => run(action.request)}><Action>{action.label}</Action></MenuItem>
              )}
            </div>
          </Stack>
        );
      })}
      {count("note") > 1 || count("check") > 1 ? (
        <div className={ROWS}>
          {count("note") > 1 ? <MenuItem id={controlAddress("bbx-composition-remove-notes", instance)} disabled={busy} onClick={() => run({ action: "remove-notes" })}><Action>Remove all notes</Action></MenuItem> : null}
          {count("check") > 1 ? <MenuItem id={controlAddress("bbx-composition-keep-checks", instance)} disabled={busy} onClick={() => run({ action: "keep-checks" })}><Action>Keep all checked words as written</Action></MenuItem> : null}
        </div>
      ) : null}
      {message === null ? null : <ErrorText>{message}</ErrorText>}
    </Stack>
  );
}

export interface CompositionCopyProps {
  cardPath: string;
  /** The region's text as on disk. */
  regionText: string;
  instance: string;
  /** Open the editor with this mark selected; `null` when there is no editor. */
  onGoTo: ((target: MarkTarget) => void) | null;
}

/** How long the `Copy…` button reads "Copied" after a copy from its panel. */
const COPIED_MS = 2000;

/** Copy to the clipboard, close the panel, and confirm on the button; a failure stays visible. */
async function copyAndClose({ text, what, close, confirm }: { text: string; what: string; close: () => void; confirm: () => void }): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    close();
    confirm();
  } catch (error) {
    console.error(`Composition: copying the ${what} failed:`, error);
    toastError(`Copying the ${what} failed`, { cause: errorMessage(error) });
  }
}

/** One `Copy…` button; its panel reads as a menu: instructions, then a row per option. */
export function CompositionCopy({ cardPath, regionText, instance, onGoTo }: CompositionCopyProps): ReactNode {
  const copy = useMemo(() => publishingCopy(regionText), [regionText]);
  const triggerLabel = copy.status === "blocked" ? `Copy options: ${String(copy.blockers.length)} to resolve before publishing` : "Copy options";
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
  }, []);
  const confirm = () => {
    if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
    setCopied(true);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <Popover
      label="Copy"
      align="right"
      width="lg"
      trigger={({ toggle, ariaProps }) => (
        <>
          <Button id={controlAddress("bbx-composition-copy", instance)} label={triggerLabel} size="sm" intent="secondary" onClick={toggle} {...ariaProps}>{copied ? "Copied" : "Copy…"}</Button>
          {/* The button's name stays put; this says the copy happened. */}
          <span role="status" className="sr-only">{copied ? "Copied" : ""}</span>
        </>
      )}
    >
      {(close) => (
        // The panel sits inside the card's prose: keep its paragraph margins out.
        <Stack gap="sm" className="not-prose">
          {copy.status === "malformed" ? (
            <Text as="p" size="sm" tone="danger">A tag in this composition is broken. Edit it to fix the tag.</Text>
          ) : copy.status === "blocked" ? (
            <ResolveList
              blockers={copy.blockers}
              cardPath={cardPath}
              regionText={regionText}
              instance={instance}
              onGoTo={onGoTo === null ? null : (target) => {
                close();
                onGoTo(target);
              }}
            />
          ) : null}
          <div className={ROWS}>
            {copy.status === "ready" ? (
              <MenuItem id={controlAddress("bbx-composition-publish-copy", instance)} onClick={() => copyAndClose({ text: copy.text, what: "text", close, confirm })}>
                <Option title="Copy text" hint="The words to publish, with the marks taken out." />
              </MenuItem>
            ) : null}
            <MenuItem id={controlAddress("bbx-composition-draft-copy", instance)} onClick={() => copyAndClose({ text: draftCopy(regionText), what: "draft", close, confirm })}>
              <Option title="Copy draft with marks" hint="Every open mark labelled, for another reader." />
            </MenuItem>
          </div>
        </Stack>
      )}
    </Popover>
  );
}
