import { Text } from "../../../components/ui/Text";

/** The line between the two ways to sign in. */
export function LoginDivider() {
  return (
    <div className="flex items-center gap-3">
      <span className="h-px flex-1 bg-warm-300" />
      <Text size="xs" tone="muted" uppercase>or</Text>
      <span className="h-px flex-1 bg-warm-300" />
    </div>
  );
}
