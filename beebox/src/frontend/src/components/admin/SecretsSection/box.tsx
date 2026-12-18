/**
 * This box's own secret situation: what it can resolve, what its agent asked
 * for and is still waiting on, and which grants have gone stale.
 *
 * Values are never here — there is no interface anywhere in this section that
 * reads one back. What a row shows is whether a value exists, what the last
 * verification concluded, and when the box last used it.
 */

import { useState } from "react";
import { trpc, type RouterOutput } from "../../../lib/trpc/client";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Accordion } from "../../ui/Accordion";
import { controlAddress } from "@shared/ui-scan/control-address";
import { Card } from "../../ui/Card";
import { Row } from "../../ui/Row";
import { Stack } from "../../ui/Stack";
import { Text } from "../../ui/Text";
import { ErrorText } from "../../ui/ErrorText";
import { Hint } from "../../ui/Hint";
import { Heading } from "../../ui/Heading";
import { SecretValueForm } from "./forms";
import { DeclaredGrantForm } from "./DeclaredGrantForm";
import { SecretUsesBlock } from "./uses";
import { RevealSecretValue } from "./RevealSecretValue";
import { friendlyDate } from "../../ui/FriendlyDate";

type BoxStatus = RouterOutput["secrets"]["boxStatus"];
type FormatHints = RouterOutput["secrets"]["formatHints"];
type GrantedSecret = BoxStatus["granted"][number];

/** The one badge that means "act now": the last probe or real use was rejected. */
function VerificationBadge({ secret }: { secret: GrantedSecret }) {
  if (secret.suspect) return <Badge tone="danger">may be expired</Badge>;
  if (secret.verified?.status === "ok") return <Badge tone="success">verified</Badge>;
  return <Badge tone="neutral">unverified</Badge>;
}

function GrantedRow({
  secret,
  slug,
  hints,
  refresh,
}: {
  secret: GrantedSecret;
  slug: string;
  hints: FormatHints | undefined;
  refresh: () => void;
}) {
  const [rotating, setRotating] = useState(false);
  const setAccess = trpc.secrets.setAccess.useMutation({ onSuccess: refresh });
  const revoke = trpc.secrets.revoke.useMutation({ onSuccess: refresh });
  const nextAccess = secret.access === "server" ? "agent" : "server";

  // One line closed: the name and its badges. Open for what it is used for and the actions.
  return (
    <Accordion
      id={controlAddress("bbx-admin-secrets-key", secret.name)}
      keepMounted={false}
      title={
        <>
          <Text mono size="sm">{secret.name}</Text>
          <Badge tone={secret.access === "agent" ? "warning" : "info"}>{secret.access}</Badge>
          {secret.hasValue ? <VerificationBadge secret={secret} /> : <Badge tone="warning">no value yet</Badge>}
          {secret.shareable === false ? <Badge tone="neutral">single-box</Badge> : null}
        </>
      }
    >
      <Stack gap="sm">
        {secret.note === undefined ? null : <Hint>{secret.note}</Hint>}
        {secret.declaredAccess === "agent" && secret.access === "server" ? (
          <Hint>The agent asked for code it writes to read this key. Raise to agent access if you agree.</Hint>
        ) : null}
        <SecretUsesBlock uses={secret.uses} />
        {secret.hasValue ? <RevealSecretValue name={secret.name} /> : null}
        <Text size="xs" tone="muted">
          {secret.lastUsed === undefined ? "Never used by this box" : `Last used ${friendlyDate(secret.lastUsed)}`}
          {secret.verified?.reason === undefined ? "" : ` · ${secret.verified.reason}`}
          {secret.probe === null ? " · no verification available" : ` · verified by: ${secret.probe}`}
        </Text>
        <Row gap="sm" wrap>
          <Button intent="secondary" onClick={() => setRotating(!rotating)}>
            {rotating ? "Close" : secret.hasValue ? "Rotate value" : "Set value"}
          </Button>
          <Button
            intent="secondary"
            loading={setAccess.isPending}
            loadingLabel="Changing…"
            onClick={() => setAccess.mutate({ box: slug, name: secret.name, access: nextAccess })}
          >
            {nextAccess === "agent" ? "Raise to agent access" : "Lower to server access"}
          </Button>
          <Button
            intent="destructive"
            loading={revoke.isPending}
            loadingLabel="Revoking…"
            onClick={() => revoke.mutate({ box: slug, name: secret.name })}
          >
            Revoke
          </Button>
        </Row>
        {/* Left open after a save — the verification verdict renders inside it. */}
        {rotating ? <SecretValueForm fixedName={secret.name} hints={hints} onSaved={refresh} /> : null}
        {setAccess.error ? <div role="alert"><ErrorText>{setAccess.error.message}</ErrorText></div> : null}
        {revoke.error ? <div role="alert"><ErrorText>{revoke.error.message}</ErrorText></div> : null}
      </Stack>
    </Accordion>
  );
}

export function BoxSecretsView({ status, hints, refresh }: { status: BoxStatus; hints: FormatHints | undefined; refresh: () => void }) {
  return (
    <Stack gap="md">
      <Hint>
        Box <Text mono>{status.slug}</Text> can resolve {status.granted.length} secret
        {status.granted.length === 1 ? "" : "s"}.
      </Hint>
      {status.granted.length === 0 ? (
        <Hint>Nothing is granted to this box yet.</Hint>
      ) : (
        <Stack gap="sm">
          {status.granted.map((secret) => (
            <GrantedRow key={secret.name} secret={secret} slug={status.slug} hints={hints} refresh={refresh} />
          ))}
        </Stack>
      )}

      {status.declaredHere.length === 0 ? null : (
        <Stack gap="xs">
          <Heading level={3}>Requested by this box's agent</Heading>
          <Hint>
            Declared slots waiting on a value and a grant — the agent named what it needs and can do nothing more.
          </Hint>
          {status.declaredHere.map((slot) => (
            <DeclaredRow key={slot.name} slot={slot} slug={status.slug} hints={hints} refresh={refresh} />
          ))}
        </Stack>
      )}

      {status.danglingGrants.length === 0 ? null : (
        <Stack gap="xs">
          <Heading level={3}>Stale grants</Heading>
          <Hint>
            These grants name secrets that no longer exist. Re-add the secret, or revoke the grant.
          </Hint>
          {status.danglingGrants.map((name) => (
            <DanglingRow key={name} name={name} slug={status.slug} refresh={refresh} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

/**
 * A slot this box's agent asked for. Empty: supply a value, granted here by
 * default at the level the agent asked for. Already holding a value (another
 * box's key, or a grant revoked here): grant it, because a new value would
 * replace a key other boxes may share.
 */
function DeclaredRow({
  slot,
  slug,
  hints,
  refresh,
}: {
  slot: BoxStatus["declaredHere"][number];
  slug: string;
  hints: FormatHints | undefined;
  refresh: () => void;
}) {
  // Which form opened is fixed when it opens: a save that fills the slot must
  // not swap the value form, and the verdict it shows, for the Grant form.
  const [open, setOpen] = useState<"supply" | "grant" | null>(null);
  const action = slot.hasValue ? "Grant to this box" : "Supply value";
  return (
    <Card border="subtle" padding="sm">
      <Stack gap="sm">
        <Row gap="sm" wrap align="center">
          <Text mono size="sm">{slot.name}</Text>
          <Badge tone={slot.hasValue ? "info" : "warning"}>
            {slot.hasValue ? "has a value, not granted" : "empty slot"}
          </Badge>
        </Row>
        {slot.note === undefined ? null : <Hint>{slot.note}</Hint>}
        <SecretUsesBlock uses={slot.uses} />
        <Row gap="sm" wrap>
          <Button intent="secondary" onClick={() => setOpen(open !== null ? null : slot.hasValue ? "grant" : "supply")}>
            {open !== null ? "Close" : action}
          </Button>
        </Row>
        {open === null ? null : open === "grant" ? (
          <DeclaredGrantForm name={slot.name} slug={slug} requested={slot.declaredAccess} onGranted={refresh} />
        ) : (
          <SecretValueForm
            fixedName={slot.name}
            hints={hints}
            grant={{ box: slug, requested: slot.declaredAccess }}
            onSaved={refresh}
          />
        )}
      </Stack>
    </Card>
  );
}

function DanglingRow({ name, slug, refresh }: { name: string; slug: string; refresh: () => void }) {
  const revoke = trpc.secrets.revoke.useMutation({ onSuccess: refresh });
  return (
    <Row gap="sm" wrap align="center">
      <Text mono size="sm">{name}</Text>
      <Button intent="destructive" loading={revoke.isPending} loadingLabel="Revoking…" onClick={() => revoke.mutate({ box: slug, name })}>
        Revoke stale grant
      </Button>
      {revoke.error ? <Text size="sm" tone="danger">{revoke.error.message}</Text> : null}
    </Row>
  );
}
