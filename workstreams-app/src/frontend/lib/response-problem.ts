function stringField(body: unknown, key: string): string | undefined {
  if (typeof body !== "object" || body === null || !(key in body)) return undefined;
  const value: unknown = Reflect.get(body, key);
  return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * One sentence for a failed response. The exhibits API answers a refusal with
 * `{ message, detail }` (the detail is the CLI's own words) or `{ error }`;
 * anything else is reported by status so the failure is never blank.
 */
export function responseProblem(input: { status: number; body: unknown }): string {
  const detail = stringField(input.body, "detail");
  const message = stringField(input.body, "message");
  if (message !== undefined && detail !== undefined) return `${message} ${detail}`;
  if (detail !== undefined) return detail;
  if (message !== undefined) return message;
  const error = stringField(input.body, "error");
  if (error !== undefined) return error;
  return `The exhibits server answered HTTP ${String(input.status)}.`;
}
