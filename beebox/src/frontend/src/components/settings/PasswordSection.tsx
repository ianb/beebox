import { useState, type FormEvent } from "react";
import { withBase } from "../../api";
import { useCurrentUserQuery } from "../../hooks/useCurrentUser";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { Hint } from "../ui/Hint";
import { Heading } from "../ui/Heading";
import { TextField } from "../ui/fields/field";

type FieldErrors = Partial<Record<"current" | "next" | "confirm", string>>;

export function PasswordSection() {
  const userQuery = useCurrentUserQuery();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (userQuery.isLoading) {
    return <Card as="section" aria-label="Password" material><Text tone="muted">Loading account…</Text></Card>;
  }
  const user = userQuery.data;
  if (!user) {
    return (
      <Card as="section" aria-label="Password" material>
        <Text tone="muted">Sign in to manage a local password.</Text>
      </Card>
    );
  }
  if (user.agentBrowsing) {
    return (
      <Card as="section" aria-label="Password" material>
        <Text tone="muted">An agent is using this browser as the owner. Only a signed-in person can change the password.</Text>
      </Card>
    );
  }
  if (!user.hasPassword) {
    return (
      <Card as="section" aria-label="Password" shadow material>
        <Stack gap="xs">
          <Heading level={2}>Password</Heading>
          <Hint>This account signs in with Google; no local password is set.</Hint>
        </Stack>
      </Card>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: FieldErrors = {};
    if (!currentPassword) nextErrors.current = "Enter your current password.";
    if (newPassword.length < 8) nextErrors.next = "Use at least 8 characters.";
    if (newPassword !== confirmPassword) nextErrors.confirm = "Passwords do not match.";
    setErrors(nextErrors);
    const first = nextErrors.current ? "bbx-settings-password-current" : nextErrors.next ? "bbx-settings-password-new" : nextErrors.confirm ? "bbx-settings-password-confirm" : null;
    if (first) {
      document.querySelector<HTMLInputElement>(`#${first}`)?.focus();
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const response = await fetch(withBase("/auth/password"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      if (!response.ok) {
        setErrors({ current: response.status === 401 ? "Current password could not be verified." : "Password could not be changed." });
        document.querySelector<HTMLInputElement>("#bbx-settings-password-current")?.focus();
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setErrors({});
      setMessage("Password changed. Other signed-in sessions have been revoked.");
    } catch (_error) {
      setErrors({ current: "Password could not be changed. Check the connection and try again." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card as="section" aria-label="Change password" shadow material>
      <form onSubmit={(event) => void submit(event)}>
        <Stack gap="md">
          <Stack gap="xs">
            <Heading level={2}>Change password</Heading>
            <Hint>Confirm your current password before choosing a new one.</Hint>
          </Stack>
          <TextField id="bbx-settings-password-current" revealable label="Current password" type="password" value={currentPassword} onChange={setCurrentPassword} error={errors.current} autoComplete="current-password" required />
          <TextField id="bbx-settings-password-new" revealable label="New password" type="password" value={newPassword} onChange={setNewPassword} error={errors.next} autoComplete="new-password" minLength={8} required />
          <TextField id="bbx-settings-password-confirm" revealable label="Confirm new password" type="password" value={confirmPassword} onChange={setConfirmPassword} error={errors.confirm} autoComplete="new-password" required />
          <Button id="bbx-settings-password-submit" className="self-start" type="submit" intent="primary" loading={submitting} loadingLabel="Changing…">Change password</Button>
          {message ? <div role="status"><Text size="sm" tone="strong">{message}</Text></div> : null}
        </Stack>
      </form>
    </Card>
  );
}
