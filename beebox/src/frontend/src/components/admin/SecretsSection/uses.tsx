/**
 * "Used for" — what a secret is spent on, on every row of the Secrets section
 * (`docs/secrets.md`, "What a secret is used for").
 *
 * A grant is a standing decision, and the question a boxholder asks months
 * later is *what breaks if I revoke this?* Two sources answer it and they are
 * shown apart rather than merged, because they carry different weight: what
 * the engine's readers DO (built-in, from the server-owned registry) and what
 * actually HAPPENED (the distinct `purpose` labels real resolves passed). The
 * second can contradict the first — a key nothing claims but something
 * resolves hourly — so it stays subordinate in style and labelled "observed".
 * What the key is and why someone wanted it is its note, shown by the row.
 */

import type { RouterOutput } from "../../../lib/trpc/client";
import { Stack } from "../../ui/Stack";
import { Text } from "../../ui/Text";
import { List } from "../../ui/List";

type SecretUses = RouterOutput["secrets"]["machineView"]["secrets"][number]["uses"];

function isEmpty(uses: SecretUses): boolean {
  return uses.builtin.length === 0 && uses.observed.length === 0;
}

export function SecretUsesBlock({ uses }: { uses: SecretUses }) {
  if (isEmpty(uses)) {
    return <Text size="xs" tone="muted">No built-in feature uses this key, and nothing has read it yet.</Text>;
  }
  return (
    <Stack gap="xs">
      <Text size="xs" tone="muted" uppercase weight="medium">Used for</Text>
      {uses.builtin.length === 0 ? null : (
        <List marker="disc" gap="xs">
          {uses.builtin.map((use) => (
            <li key={`builtin-${use}`}>
              <Text size="sm" tone="subtle">{use}</Text>
            </li>
          ))}
        </List>
      )}
      {uses.observed.length === 0 ? null : (
        <Text size="xs" tone="muted" italic>observed: {uses.observed.join(" · ")}</Text>
      )}
    </Stack>
  );
}
