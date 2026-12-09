/** Format one log argument into a string, roughly matching console.log semantics. */
export function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "bigint") return `${value}n`;
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return String(value);
  }
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value);
  } catch (e) {
    void e;
    return "[unserializable]";
  }
}

/** Join log arguments into a single space-separated line. */
export function formatArgs(args: readonly unknown[]): string {
  return args.map(formatValue).join(" ");
}

/** The longest run of `char` in `text` (a loop: a spread of every run's length overflows the call stack on a long text). */
export function longestRun(text: string, char: string): number {
  let longest = 0;
  let run = 0;
  for (const c of text) {
    run = c === char ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}
