/**
 * The access choice for a grant, in plain words (`plan:secrets-add-grant`).
 *
 * The two levels are engine vocabulary (`docs/secrets.md`, "Access levels");
 * the person granting needs what each lets happen. `server`: Bee Box's own
 * features read the key, and Bee Box refuses to hand it to code the agent
 * writes. `agent`: that code may also ask for it, and each request is logged.
 * On a host with per-box users `server` is a rule inside the engine rather
 * than a file barrier, so the wording describes what Bee Box does, not what a
 * process could never reach.
 *
 * When the box's agent declared the key, it said which level it needs
 * (`declaredAccess`). The control starts there and says so; it never goes
 * further than the agent asked, and nothing is granted until the person saves.
 */

import { CheckboxField, RadioGroup } from "../../ui/fields/field";
import { Stack } from "../../ui/Stack";
import type { RouterOutput } from "../../../lib/trpc/client";

type AccessLevel = RouterOutput["secrets"]["machineView"]["secrets"][number]["grants"][string];

const LABELS: Record<AccessLevel, { label: string; description: string }> = {
  server: {
    label: "Only Bee Box's built-in features",
    description: "Features such as transcription or search use the key. Bee Box will not hand it to code the agent writes.",
  },
  agent: {
    label: "Also code the agent writes",
    description: "Tricks and scripts the agent writes can ask Bee Box for the key when they run. Bee Box keeps a log of those requests.",
  },
};

/** Where the control starts: what the agent asked for, else the lower level. */
export function initialAccess(requested: AccessLevel | undefined): AccessLevel {
  return requested ?? "server";
}

/** One line naming the agent's request, or null when it made none. */
export function requestedAccessLine(requested: AccessLevel | undefined): string | null {
  if (requested === undefined) return null;
  return requested === "agent"
    ? "The agent asked for this: code it writes needs to read the key."
    : "The agent asked for built-in features only.";
}

export function AccessField({
  idPrefix,
  value,
  onChange,
  requested,
}: {
  idPrefix?: string;
  value: AccessLevel;
  onChange: (value: AccessLevel) => void;
  requested: AccessLevel | undefined;
}) {
  return (
    <RadioGroup
      idPrefix={idPrefix}
      variant="cards"
      label="Who may use it"
      helper={requestedAccessLine(requested) ?? undefined}
      value={value}
      onChange={(next) => onChange(next === "agent" ? "agent" : "server")}
      options={(["server", "agent"] as const).map((level) => ({ value: level, ...LABELS[level] }))}
    />
  );
}

/** "Use this key in this box" and, while it is checked, who may use it. */
export function GrantChoice({
  ids,
  grantHere,
  onGrantHereChange,
  access,
  onAccessChange,
  requested,
}: {
  ids: { grant: string; access: string } | undefined;
  grantHere: boolean;
  onGrantHereChange: (grantHere: boolean) => void;
  access: AccessLevel;
  onAccessChange: (access: AccessLevel) => void;
  requested: AccessLevel | undefined;
}) {
  return (
    <Stack gap="sm">
      <CheckboxField
        id={ids?.grant}
        label="Use this key in this box"
        helper={grantHere ? undefined : "This save grants the key to no box. A box that already holds a grant for this name keeps using it."}
        checked={grantHere}
        onChange={onGrantHereChange}
      />
      {grantHere ? (
        <AccessField idPrefix={ids?.access} value={access} onChange={onAccessChange} requested={requested} />
      ) : null}
    </Stack>
  );
}
