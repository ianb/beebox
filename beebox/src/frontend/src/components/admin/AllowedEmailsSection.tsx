/** Box access list and operator-issued password resets for existing members. */

import { allowedUserKind, type AllowedUserKind } from "@shared/account-admin";
import { useAllowedEmails, type ResetLink } from "../../hooks/useAllowedEmails";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { InlineAction } from "../ui/InlineAction";
import { Row } from "../ui/Row";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { ErrorText } from "../ui/ErrorText";
import { Hint } from "../ui/Hint";
import { TextField } from "../ui/fields/field";
import { isComposing } from "../../lib/ime";
import { AdminSectionCard } from "./AdminSectionCard";
import { StatusMessage } from "../ui/StatusMessage";
import { friendlyDate } from "../ui/FriendlyDate";

const DESCRIPTION = "Email addresses that can access this box. Leave empty to keep the box owner-only.";

function AccountBadge({ kind, googleLoginConfigured }: {
  kind: AllowedUserKind;
  googleLoginConfigured: boolean;
}) {
  if (kind === "local-member" || kind === "local-owner") {
    return <Badge tone="success">Local password account</Badge>;
  }
  if (kind === "owner-entry") return <Badge tone="neutral">Owner</Badge>;
  if (kind === "unknown") return <Badge tone="warning">Password status unavailable</Badge>;
  if (googleLoginConfigured) return <Badge tone="info">Google sign-in only</Badge>;
  return <Badge tone="info">Needs account setup</Badge>;
}

/** No badge until the account status has loaded. */
function UserAccountBadge({ kind, googleLoginConfigured }: { kind: AllowedUserKind | null; googleLoginConfigured: boolean }) {
  return kind === null ? null : <AccountBadge kind={kind} googleLoginConfigured={googleLoginConfigured} />;
}

function AccountStatusNotice({ reason }: { reason: string }) {
  return (
    <div role="alert">
      <ErrorText>Password-account details and resets could not be loaded. {reason}</ErrorText>
    </div>
  );
}

function AllowedUserRows(options: {
  emails: string[];
  kindOf: (email: string) => AllowedUserKind | null;
  googleLoginConfigured: boolean;
  resettingEmail: string | null;
  removingEmail: string | null;
  onReset: (email: string) => Promise<void>;
  onRemove: (email: string) => Promise<void>;
}) {
  if (options.emails.length === 0) {
    return (
      <Card background="warm" border="subtle" padding="sm">
        <Hint>Owner-only — no additional users can access this box.</Hint>
      </Card>
    );
  }
  return (
    <Stack gap="sm">
      {options.emails.map((email) => (
        <Card key={email} background="warm" border="subtle" padding="sm">
          <Row justify="between" wrap>
            <Stack gap="xs" className="min-w-0 flex-1">
              <Text size="sm" breakAll>{email}</Text>
              <div>
                <UserAccountBadge kind={options.kindOf(email)} googleLoginConfigured={options.googleLoginConfigured} />
              </div>
            </Stack>
            <Row gap="md">
              {options.kindOf(email) === "local-member" ? (
                <InlineAction onClick={() => options.onReset(email)} disabled={options.resettingEmail === email}>
                  Reset password
                </InlineAction>
              ) : null}
              <InlineAction
                intent="danger"
                onClick={() => options.onRemove(email)}
                disabled={options.removingEmail === email}
              >
                Remove
              </InlineAction>
            </Row>
          </Row>
        </Card>
      ))}
    </Stack>
  );
}

function ResetLinkCard({ resetLink }: { resetLink: ResetLink }) {
  return (
    <Card background="warm" border="subtle" padding="sm">
      <Stack gap="sm">
        <Text size="sm" weight="medium">Password reset link for {resetLink.email}</Text>
        <Text mono breakAll size="sm">{resetLink.url}</Text>
        <Text size="xs" tone="muted">Expires {friendlyDate(resetLink.expiresAt, "time")}</Text>
        <Text size="xs" tone="muted">
          Single-use. Creating another link replaces this one. Send it only through a trusted channel.
        </Text>
        <Button
          id="bbx-admin-reset-link-copy"
          className="self-start"
          type="button"
          intent="secondary"
          onClick={() => navigator.clipboard.writeText(resetLink.url)}
          flash={{ label: "Copied", failLabel: "Copy failed" }}
        >
          Copy reset link
        </Button>
      </Stack>
    </Card>
  );
}

function LoadingAllowedUsers() {
  return (
    <AdminSectionCard id="allowed-users" description={DESCRIPTION} busy>
      <StatusMessage variant="inline" busy>Loading allowed users…</StatusMessage>
    </AdminSectionCard>
  );
}

export function AllowedEmailsSection() {
  const {
    configQuery,
    accountsQuery,
    updateMutation,
    resetMutation,
    emails,
    newEmail,
    setNewEmail,
    checking,
    pendingExistingEmail,
    setPendingExistingEmail,
    localError,
    resetLink,
    resettingEmail,
    removingEmail,
    saveEmails,
    addEmail,
    createReset,
  } = useAllowedEmails();

  if (configQuery.isLoading) return <LoadingAllowedUsers />;

  const queryError = configQuery.error?.message ?? null;
  const mutationError = resetMutation.error?.message ?? updateMutation.error?.message ?? localError;
  const ownerEmail = configQuery.data?.ownerEmail ?? null;
  const kindOf = (email: string) =>
    accountsQuery.isPending ? null : allowedUserKind(email, { ownerEmail, accounts: accountsQuery.data?.accounts ?? null });
  const visibleEmails = emails.filter((email) => email !== configQuery.data?.ownerEmail);

  return (
    <AdminSectionCard id="allowed-users" description={DESCRIPTION}>
      {configQuery.data?.ownerEmail ? (
        <Card background="warm" border="subtle" padding="sm">
          <Row justify="between" wrap>
            <Text size="sm" breakAll>{configQuery.data.ownerEmail}</Text>
            <Text size="xs" tone="muted">owner — always has access</Text>
          </Row>
        </Card>
      ) : null}

      {accountsQuery.error ? <AccountStatusNotice reason={accountsQuery.error.message} /> : null}

      <AllowedUserRows
        emails={visibleEmails}
        kindOf={kindOf}
        googleLoginConfigured={accountsQuery.data?.googleLogin === true}
        resettingEmail={resettingEmail}
        removingEmail={removingEmail}
        onReset={createReset}
        onRemove={(email) => saveEmails(emails.filter((candidate) => candidate !== email), email)}
      />

      <Row gap="sm" align="start">
        <TextField
          id="bbx-admin-allowed-email-input"
          label="Allowed email"
          hideLabel
          type="email"
          value={newEmail}
          onChange={(value) => {
            setNewEmail(value);
            setPendingExistingEmail(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isComposing(event.nativeEvent)) {
              event.preventDefault();
              void addEmail();
            }
          }}
          placeholder="user@example.com"
          className="flex-1"
        />
        <Button
          id="bbx-admin-allowed-email-add"
          intent="primary"
          onClick={() => void addEmail()}
          disabled={!newEmail.trim().includes("@")}
          loading={updateMutation.isPending || checking}
          loadingLabel={checking ? "Checking…" : "Saving…"}
        >
          Add
        </Button>
      </Row>

      {pendingExistingEmail ? (
        <Card background="info" border="subtle" padding="sm">
          <Text size="sm">
            A local password account already exists for {pendingExistingEmail}. Adding it grants that account
            access; click Add again to confirm.
          </Text>
        </Card>
      ) : null}

      {resetLink ? <ResetLinkCard resetLink={resetLink} /> : null}

      {queryError || mutationError ? <ErrorText>{queryError ?? mutationError}</ErrorText> : null}
    </AdminSectionCard>
  );
}
