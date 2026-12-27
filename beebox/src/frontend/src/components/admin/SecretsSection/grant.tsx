/**
 * Grant an existing machine-level name to this box: one store, many boxes, so
 * a second box borrows a key instead of getting a second copy of it. First in
 * the "Add a key to this box" group (`view.tsx`). Also which names the machine
 * already holds, for the warning in the add form (`forms.tsx`).
 */

import { useState, type FormEvent } from "react";
import { trpc, type RouterOutput } from "../../../lib/trpc/client";
import { Button } from "../../ui/Button";
import { Row } from "../../ui/Row";
import { Stack } from "../../ui/Stack";
import { Text } from "../../ui/Text";
import { ErrorText } from "../../ui/ErrorText";
import { SelectField } from "../../ui/fields/field";
import { AccessField, initialAccess } from "./access";

type MachineView = RouterOutput["secrets"]["machineView"];
type MachineSecret = MachineView["secrets"][number];

/** What this box's agent asked for on a name, when it declared it. */
function requestedHere(secret: MachineSecret | undefined, thisBox: string): MachineSecret["declaredAccess"] {
  return secret?.declaredBy === thisBox ? secret.declaredAccess : undefined;
}

/** The names another box holds that this box does not, filtered by shareability — shared
 *  by {@link GrantExistingForm} and the parent's decision whether to show the form at all. */
export function grantableSecrets(machine: MachineView, grantedNames: string[]): MachineView["secrets"] {
  return machine.secrets.filter(
    (secret) =>
      !grantedNames.includes(secret.name) &&
      (secret.shareable !== false || secret.owningBox === machine.thisBox),
  );
}

/**
 * What the add form must say before it writes over a stored value: which other
 * boxes use it, and how this box stands to it. `granted`: this box uses it too.
 * `grantable`: this box could be granted the stored value instead. `owned`:
 * another box owns it exclusively.
 */
export interface HeldKey { boxes: string[]; thisBox: "granted" | "grantable" | "owned" }

/**
 * The names that hold a value the add form would replace for someone else: every
 * one this box has no grant for, and one it has when another box uses it too.
 */
export type HeldElsewhere = ReadonlyMap<string, HeldKey>;

export function heldElsewhere(machine: MachineView, grantedNames: string[]): HeldElsewhere {
  const grantable = new Set(grantableSecrets(machine, grantedNames).map((secret) => secret.name));
  const held = new Map<string, HeldKey>();
  for (const secret of machine.secrets) {
    if (!secret.hasValue) continue;
    const granted = grantedNames.includes(secret.name);
    const boxes = Object.keys(secret.grants).filter((box) => box !== machine.thisBox).toSorted();
    if (granted && boxes.length === 0) continue;
    held.set(secret.name, { boxes, thisBox: granted ? "granted" : grantable.has(secret.name) ? "grantable" : "owned" });
  }
  return held;
}

/**
 * The picker hides names another box owns exclusively (`shareable: false`) —
 * a publish bucket token belongs to one box, so offering it here would only
 * produce a refusal.
 */
export function GrantExistingForm({
  machine,
  grantedNames,
  onGranted,
}: {
  machine: MachineView;
  grantedNames: string[];
  onGranted: () => void;
}) {
  const grantable = grantableSecrets(machine, grantedNames);
  const [name, setName] = useState("");
  // A name a refresh removed from the options (granted meanwhile) is never
  // submitted: the selection falls back to the first one still offered.
  const chosenName = grantable.some((secret) => secret.name === name) ? name : grantable[0]?.name;
  const requested = requestedHere(grantable.find((secret) => secret.name === chosenName), machine.thisBox);
  // The access choice belongs to one key: on any other key the control
  // starts over at what the agent asked for on that one.
  const [choice, setChoice] = useState<{ name: string; access: "server" | "agent" } | null>(null);
  const access = choice !== null && choice.name === chosenName ? choice.access : initialAccess(requested);
  const setAccess = (next: "server" | "agent") => {
    if (chosenName !== undefined) setChoice({ name: chosenName, access: next });
  };
  const grant = trpc.secrets.grant.useMutation();

  if (grantable.length === 0) {
    return <Text size="sm" tone="muted">Every secret on this machine is already granted to this box.</Text>;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (chosenName === undefined) return;
    try {
      await grant.mutateAsync({ box: machine.thisBox, name: chosenName, access });
      setName("");
      setChoice(null);
      onGranted();
    } catch (_error) {
      // The mutation's error state renders below the button.
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <Stack gap="sm">
        <SelectField
          id="bbx-admin-secrets-grant-name"
          label="Grant a key this machine already has"
          helper="Keys another box owns exclusively are not offered."
          value={chosenName ?? ""}
          onChange={(next) => { setName(next); setChoice(null); }}
          options={grantable.map((secret) => ({ value: secret.name, label: secret.name }))}
        />
        <AccessField idPrefix="bbx-admin-secrets-grant-access" value={access} onChange={setAccess} requested={requested} />
        <Row gap="sm" wrap>
          <Button id="bbx-admin-secrets-grant-submit" type="submit" intent="primary" loading={grant.isPending} loadingLabel="Granting…">Grant</Button>
        </Row>
        {grant.error ? <div role="alert"><ErrorText>{grant.error.message}</ErrorText></div> : null}
      </Stack>
    </form>
  );
}
