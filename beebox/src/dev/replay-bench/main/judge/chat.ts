/** Which chat a case came from. Many recorded cases can be one chat, which then counts many times per message. */

/** A recorded case id ends with the message's place in its chat (`recorded/import/core.ts`); any other case stands alone. */
export function chatOf({ caseId, origin }: { caseId: string; origin: "synthetic" | "recorded" }): string {
  return origin === "recorded" ? caseId.replace(/-\d{3}$/, "") : caseId;
}

/** One case of each chat, then the next of each, so judging that stops early has still seen every chat. */
export function acrossChats<T>(items: readonly T[], chat: (item: T) => string): T[] {
  const seen = new Map<string, number>();
  const placed = items.map((item) => {
    const place = seen.get(chat(item)) ?? 0;
    seen.set(chat(item), place + 1);
    return { item, place };
  });
  return placed.toSorted((x, y) => x.place - y.place).map(({ item }) => item);
}
