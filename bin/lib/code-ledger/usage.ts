/**
 * Reduce the raw counts from `collect-box-usage.py` to what may be public:
 * only surfaces that exist in this repository, as totals and box counts. Names
 * a box invented (its own tricks, views, card types) never pass.
 */
import { z } from "zod";

const perBox = z.record(z.string(), z.array(z.union([z.number(), z.string(), z.boolean()])));

export const rawUsageSchema = z.object({
  boxes: z.number(),
  cards: perBox,
  verbs: perBox,
  access: z
    .object({
      calls: z.record(z.string(), z.number()),
      routes: z.record(z.string(), z.number()),
      first: z.string(),
      until: z.string(),
    })
    .optional(),
});

type RawUsage = z.infer<typeof rawUsageSchema>;

export interface SurfaceUsage {
  /** Cards present, commands run, or requests answered. */
  uses: number;
  /** Boxes it was seen in; null where the source does not say. */
  boxes: number | null;
}

const camel = (name: string): string => name.replaceAll(/-(\w)/g, (_match, letter: string) => letter.toUpperCase());

function fromBoxes(counts: (number | string | boolean)[] | undefined): SurfaceUsage {
  const numbers = (counts ?? []).filter((count) => typeof count === "number");
  return { uses: numbers.reduce((sum, count) => sum + count, 0), boxes: numbers.length };
}

/** Requests whose logged shape (`chat/send`) is the start of the route's path. */
function routeUses(path: string, routes: Record<string, number>): number {
  const wanted = path.split("/").slice(2).filter((part) => !/^[$*:]/.test(part));
  let uses = 0;
  for (const [route, count] of Object.entries(routes)) {
    const [, shape = ""] = route.split(" ");
    if (shape === wanted.slice(0, shape.split("/").length).join("/")) uses += count;
  }
  return uses;
}

/** Null when no source here can observe the surface. */
export function usageOf(surface: string, raw: RawUsage): SurfaceUsage | null {
  const colon = surface.indexOf(":");
  const kind = surface.slice(0, colon);
  const name = surface.slice(colon + 1);
  if (kind === "card") return fromBoxes(raw.cards[name]);
  if (kind === "verb") {
    const plain = fromBoxes(raw.verbs[name]);
    const engine = fromBoxes(raw.verbs[`engine ${name}`]);
    return { uses: plain.uses + engine.uses, boxes: Math.max(plain.boxes ?? 0, engine.boxes ?? 0) };
  }
  if (raw.access === undefined) return null;
  if (kind === "trpc") {
    const [router = "", procedure = ""] = name.split(".");
    return { uses: raw.access.calls[`${camel(router)}.${procedure}`] ?? 0, boxes: null };
  }
  if (kind === "http" && name.startsWith("/api/")) return { uses: routeUses(name, raw.access.routes), boxes: null };
  return null;
}
