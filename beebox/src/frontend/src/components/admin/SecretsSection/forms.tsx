/**
 * The value form for the admin Secrets section: supplying or rotating a
 * secret's value, and, for a name this box does not hold yet, granting it in
 * the same save ("Use this key in this box", on by default).
 *
 * The value input is masked and write-only — nothing in this section can read a
 * stored value back, so "rotate" replaces and "set" fills, and neither ever
 * shows what is already there.
 *
 * Format checking is a HINT, never a gate: the warnings below sit under the
 * input and the submit button stays enabled, because provider key formats drift
 * and a hard format gate would brick key entry the day a prefix changes.
 */

import { useState, type FormEvent } from "react";
import { suggestSecretName } from "@shared/secret-name-suggest.js";
import { trpc, type RouterInput, type RouterOutput } from "../../../lib/trpc/client";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { InlineAction } from "../../ui/InlineAction";
import { Row } from "../../ui/Row";
import { Stack } from "../../ui/Stack";
import { Text } from "../../ui/Text";
import { ErrorText } from "../../ui/ErrorText";
import { Hint } from "../../ui/Hint";
import { Notice } from "../../ui/Notice";
import { TextField } from "../../ui/fields/field";
import { GuidePanel, postSaveMessage, type SecretGuideEntry } from "./guide";
import { GrantChoice, initialAccess } from "./access";
import type { HeldElsewhere, HeldKey } from "./grant";

type FormatHints = RouterOutput["secrets"]["formatHints"];

/** The registry entry for a name. */
function formatHintFor(hints: FormatHints | undefined, name: string): FormatHints[number] | null {
  return hints?.find((entry) => entry.key === name) ?? null;
}

/**
 * The warnings the UI can compute as the boxholder types. A subset of the
 * server's checks on purpose — the registry's regular expressions stay on the
 * server rather than being rebuilt from a string in the browser — and the
 * authoritative list comes back from the save either way.
 */
function liveWarnings(entry: FormatHints[number] | null, value: string): string[] {
  if (entry === null || value === "") return [];
  const warnings: string[] = [];
  if (value !== value.trim()) warnings.push("There is leading or trailing whitespace — usually a copy-paste artifact.");
  const trimmed = value.trim();
  if (entry.prefix !== undefined && !trimmed.startsWith(entry.prefix)) {
    warnings.push(`Keys for this service usually start with "${entry.prefix}".`);
  }
  if (entry.minLength !== undefined && trimmed.length < entry.minLength) {
    warnings.push(`This looks short (${trimmed.length} characters) — a truncated paste?`);
  }
  if (entry.maxLength !== undefined && trimmed.length > entry.maxLength) {
    warnings.push(`This looks long (${trimmed.length} characters) — did extra text come along?`);
  }
  return warnings;
}

function WarningList({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <Stack gap="xs">
      {warnings.map((warning) => (
        <Text key={warning} size="sm" tone="emphasis">{warning}</Text>
      ))}
    </Stack>
  );
}

/** Stable ids for the one primary (non-repeated) instance of this form — the "Connect a service" / "Something else" add flow. */
export interface SecretValueFormIds {
  name: string;
  value: string;
  note: string;
  grant: string;
  access: string;
  submit: string;
}

/**
 * The free-text Name field ("Something else"), with the near-miss suggestion
 * inline underneath — advisory, never blocking (`suggestSecretName`, warn on
 * a normalized match rather than rewriting or refusing the typed name).
 */
function NameFieldWithSuggestion({
  id,
  name,
  onNameChange,
  knownNames,
}: {
  id: string | undefined;
  name: string;
  onNameChange: (name: string) => void;
  knownNames: string[];
}) {
  const [suggestionDismissed, setSuggestionDismissed] = useState(false);
  const suggestion = suggestionDismissed ? null : suggestSecretName(name, knownNames);
  return (
    <Stack gap="xs">
      <TextField
        id={id}
        identifier
        label="Name"
        value={name}
        onChange={(next) => { onNameChange(next); setSuggestionDismissed(false); }}
        placeholder="e.g. weatherapi"
        required
      />
      {suggestion === null ? null : (
        <Text size="sm" tone="emphasis">
          Did you mean <Text mono size="sm">{suggestion}</Text>? Nothing reads a secret named <Text mono size="sm">{name}</Text>.{" "}
          <InlineAction onClick={() => { onNameChange(suggestion); setSuggestionDismissed(true); }} intent="emphatic">
            Use {suggestion}
          </InlineAction>
        </Text>
      )}
    </Stack>
  );
}

/**
 * The secret value: the format entry lends its prefix as the placeholder and
 * its hint as the helper.
 *
 * Text semantics keep password managers from treating this as a login; CSS
 * masks the text while it is typed.
 */
function ValueField({ id, entry, value, onChange }: { id?: string; entry: FormatHints[number] | null; value: string; onChange: (value: string) => void }) {
  return (
    <TextField
      id={id}
      label="Value"
      type="text"
      inputClassName="bbx-secret-value-mask"
      value={value}
      onChange={onChange}
      autoComplete="off"
      spellCheck={false}
      autoCapitalize="off"
      required
      placeholder={entry === null || entry.prefix === undefined ? undefined : `${entry.prefix}…`}
      helper={entry === null ? "Stored in the machine secret store." : entry.hint}
    />
  );
}

/**
 * Said before a save that would replace a key other boxes use: the store holds
 * one value per name, so typing a held name here is a machine-wide change, not
 * a second copy (issues/bugs/2026-09-21-granting-an-existing-key-to-a-box-is-hidden-and-unguided.md).
 */
export function HeldNotice({ name, held }: { name: string; held: HeldKey }) {
  const others = held.boxes.join(", ");
  const usedBy = held.thisBox === "granted" ? `, used by this box and by ${others}.`
    : held.boxes.length === 0 ? ". No box uses it yet." : `, used by ${others}.`;
  return (
    <Notice tone="warning" id="bbx-admin-secrets-add-held">
      <p>
        This machine already has a key named <Text mono size="sm">{name}</Text>
        {usedBy}
        {held.thisBox === "grantable" ? " To use it in this box, choose it under “Grant a key this machine already has”." : null}
        {held.thisBox === "owned" ? " Another box owns it, so this box cannot use it." : null}
      </p>
      <p>Saving a value here replaces that key{held.boxes.length === 0 ? "" : " for every box that uses it"}.</p>
    </Notice>
  );
}

/** The machine's names for the add form, and whether they are current. */
export interface HeldCheck {
  held: HeldElsewhere;
  /** `checking` and `failed`: `held` may lack a key another box added since, so nothing is saved. */
  state: "current" | "checking" | "failed";
  handleRetry: () => void;
}

/** Why Save is off while the machine's names are not known to be current. */
function HeldCheckStatus({ check }: { check: HeldCheck | undefined }) {
  if (check === undefined || check.state === "current") return null;
  if (check.state === "checking") return <Hint>Checking which keys this machine already has…</Hint>;
  return (
    <Hint>
      You cannot save yet. The check for keys this machine already has failed, so a save could replace another box&apos;s key.{" "}
      <InlineAction onClick={check.handleRetry}>Check again</InlineAction>
    </Hint>
  );
}

type SetValueResult = RouterOutput["secrets"]["setValue"];
type SetValueInput = RouterInput["secrets"]["setValue"];
type AccessLevel = NonNullable<SetValueInput["grant"]>["access"];

/** A box this form may grant the key to, and what its agent asked for. */
export interface SecretGrantTarget {
  box: string;
  requested: AccessLevel | undefined;
}

/** The mutation input: a blank note is omitted, and a chosen grant rides along. */
function setValueInput(fields: { name: string; value: string; note: string; grant: SetValueInput["grant"] }): SetValueInput {
  const { name, value, note, grant } = fields;
  return {
    name: name.trim(),
    value,
    ...(note.trim() === "" ? {} : { note: note.trim() }),
    ...(grant === undefined ? {} : { grant }),
  };
}

/** The line after a save — a rejected value reads as danger, everything else as the plain result. */
function SavedStatus({ saved, uses }: { saved: SetValueResult; uses: string[] }) {
  return (
    <div role="status">
      <Stack gap="xs">
        <WarningList warnings={saved.warnings} />
        <Text as="p" size="sm" tone={saved.verified.status === "failed" ? "danger" : undefined}>
          {postSaveMessage({ granted: saved.granted, verified: saved.verified, uses })}
        </Text>
      </Stack>
    </div>
  );
}

/**
 * Set or rotate one secret's value. `name` fixed means "use this name" —
 * rotating an already-granted secret, filling a declared slot, or adding a
 * new one via a guide button; `name` editable means free-text entry
 * ("Something else"). `grant`, when set, offers "Use this key in this box"
 * (checked by default) and the access choice, starting at what the agent
 * asked for — set for a new key and for an empty slot the agent declared;
 * omitted for a rotation, whose grant already exists.
 */
export function SecretValueForm({
  fixedName,
  hints,
  guides,
  grant,
  ids,
  heldCheck,
  onSaved,
}: {
  fixedName: string | null;
  hints: FormatHints | undefined;
  guides?: SecretGuideEntry[];
  grant?: SecretGrantTarget;
  ids?: SecretValueFormIds;
  /** Set where the form adds a key: names a save would replace for other boxes. */
  heldCheck?: HeldCheck;
  onSaved: () => void;
}) {
  const [name, setName] = useState(fixedName ?? "");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [grantHere, setGrantHere] = useState(true);
  const [access, setAccess] = useState<AccessLevel>(initialAccess(grant?.requested));
  const setValueMutation = trpc.secrets.setValue.useMutation();
  const effectiveName = fixedName ?? name.trim();
  const entry = formatHintFor(hints, effectiveName);
  const warnings = liveWarnings(entry, value);
  const guide = guides?.find((candidate) => candidate.key === effectiveName) ?? null;
  const heldHere = heldCheck?.held.get(effectiveName);
  const namesCurrent = heldCheck === undefined || heldCheck.state === "current";
  const uses = guide === null ? [] : guide.uses;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "" || value === "" || !namesCurrent) return;
    try {
      const chosenGrant = grant !== undefined && grantHere ? { box: grant.box, access } : undefined;
      await setValueMutation.mutateAsync(setValueInput({ name, value, note, grant: chosenGrant }));
      setValue("");
      onSaved();
    } catch (_error) {
      // The mutation's error state renders below the button.
    }
  };

  const saved = setValueMutation.data;
  // A save the provider accepted (or could not check) is finished: the empty
  // form and its guide would only suggest something remains to do. A rejected
  // value keeps the form so the corrected key can be pasted straight away.
  if (saved !== undefined && saved.verified.status !== "failed") {
    return (
      <Card background="warm" border="subtle" padding="sm">
        <SavedStatus saved={saved} uses={uses} />
      </Card>
    );
  }
  return (
    <Card background="warm" border="subtle" padding="sm">
      <form onSubmit={(event) => void submit(event)}>
        <Stack gap="sm">
          {guide === null ? null : <GuidePanel guide={guide} />}
          {fixedName === null ? (
            <NameFieldWithSuggestion
              id={ids?.name}
              name={name}
              onNameChange={setName}
              knownNames={(guides ?? []).map((candidate) => candidate.key)}
            />
          ) : (
            <Hint>For <Text mono>{fixedName}</Text></Hint>
          )}
          {heldHere === undefined ? null : <HeldNotice name={effectiveName} held={heldHere} />}
          <ValueField id={ids?.value} entry={entry} value={value} onChange={setValue} />
          {fixedName === null ? (
            <TextField id={ids?.note} label="Note (optional)" value={note} onChange={setNote} placeholder="What it is and what it is for" />
          ) : null}
          {grant === undefined ? null : (
            <GrantChoice
              ids={ids}
              grantHere={grantHere}
              onGrantHereChange={setGrantHere}
              access={access}
              onAccessChange={setAccess}
              requested={grant.requested}
            />
          )}

          <WarningList warnings={warnings} />
          <HeldCheckStatus check={heldCheck} />
          <Row gap="sm" wrap>
            <Button id={ids?.submit} type="submit" intent="primary" disabled={!namesCurrent} loading={setValueMutation.isPending} loadingLabel="Saving…">
              {heldHere === undefined ? "Save and verify" : "Replace the key and verify"}
            </Button>
          </Row>
          {saved ? <SavedStatus saved={saved} uses={uses} /> : null}
          {setValueMutation.error ? (
            <div role="alert"><ErrorText>{setValueMutation.error.message}</ErrorText></div>
          ) : null}
        </Stack>
      </form>
    </Card>
  );
}
