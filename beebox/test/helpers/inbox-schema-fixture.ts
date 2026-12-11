// A box-local card type that accepts submitted batches, for the submission
// tests. It is a schema file a test writes into a box, the way a box author
// would: the route and `acceptSubmission` serve any loaded schema that
// declares `submissions`.

export const INBOX_CARD_TYPE = "test-inbox";
export const INBOX_SCHEMA_PATH = "src/schemas/test-inbox.ts";

/** `closed: true` refuses; each record needs `permalink` and `text`; a record's `photo` names an uploaded file. */
export const INBOX_SCHEMA_SOURCE = `import { body, cardSchema } from "beebox/cards";
import { z } from "beebox/schema";

const Manifest = z.object({
  coverage: z.object({ scanned: z.number() }).passthrough(),
  records: z.array(z.object({ permalink: z.string(), text: z.string(), photo: z.string().optional() })),
});

export default cardSchema("${INBOX_CARD_TYPE}", {
  description: "A box-local inbox that accepts submitted batches",
  fields: {
    closed: z.boolean().optional(),
    "last-upload": z.string().datetime({ offset: true }).optional(),
    body: body(z.string()),
  },
  submissions: {
    dir: "inbox",
    refusal: (fields) => (fields["closed"] === true ? "this task is closed and no longer accepts submissions" : null),
    validate: async ({ manifest, fileNames }) => {
      const parsed = Manifest.safeParse(manifest);
      if (!parsed.success) {
        return {
          ok: false,
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.map((part, i) => (typeof part === "number" ? "[" + String(part) + "]" : (i === 0 ? "" : ".") + String(part))).join(""),
            message: issue.message,
          })),
        };
      }
      const named = new Set(parsed.data.records.flatMap((record) => (record.photo === undefined ? [] : [record.photo])));
      const stray = fileNames.filter((name) => !named.has(name));
      if (stray.length > 0) {
        return { ok: false, issues: stray.map((name) => ({ path: "files/" + name, message: JSON.stringify(name) + " is not referenced by any record" })) };
      }
      return { ok: true, count: parsed.data.records.length, manifest: parsed.data };
    },
  },
});
`;

/** A card of the inbox type: title, optional `closed`, and a prompt body. */
export function inboxCardText(options: { title: string; closed?: boolean }): string {
  const closed = options.closed === true ? "closed: true\n" : "";
  return `---\ntitle: ${options.title}\n${closed}---\nScan the feed for show announcements.\n`;
}
