/**
 * The name to show for a person known by email. An account with no display name
 * arrives with no name, or with its email in the name's place; both give the
 * part before the @. Any other name is returned as it is.
 */
export function personName({ email, name }: { email: string; name: string | null }): string {
  if (name !== null && name !== "" && name.toLowerCase() !== email.toLowerCase()) return name;
  const at = email.indexOf("@");
  return at > 0 ? email.slice(0, at) : email;
}
