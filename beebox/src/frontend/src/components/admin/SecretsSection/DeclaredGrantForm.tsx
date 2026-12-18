/**
 * Granting a declared slot that already holds a value — the "has a value, not
 * granted" row. The value may be another box's key, so this form grants it
 * rather than asking for a new one; the access choice starts at what this
 * box's agent asked for.
 */

import { useState } from "react";
import { trpc, type RouterOutput } from "../../../lib/trpc/client";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { Row } from "../../ui/Row";
import { Stack } from "../../ui/Stack";
import { ErrorText } from "../../ui/ErrorText";
import { AccessField, initialAccess } from "./access";

type AccessLevel = RouterOutput["secrets"]["boxStatus"]["granted"][number]["access"];

export function DeclaredGrantForm({
  name,
  slug,
  requested,
  onGranted,
}: {
  name: string;
  slug: string;
  requested: AccessLevel | undefined;
  onGranted: () => void;
}) {
  const [access, setAccess] = useState<AccessLevel>(initialAccess(requested));
  const grant = trpc.secrets.grant.useMutation({ onSuccess: onGranted });
  return (
    <Card background="warm" border="subtle" padding="sm">
      <Stack gap="sm">
        <AccessField value={access} onChange={setAccess} requested={requested} />
        <Row gap="sm" wrap>
          <Button intent="primary" loading={grant.isPending} loadingLabel="Granting…" onClick={() => grant.mutate({ box: slug, name, access })}>
            Grant
          </Button>
        </Row>
        {grant.error ? <div role="alert"><ErrorText>{grant.error.message}</ErrorText></div> : null}
      </Stack>
    </Card>
  );
}
