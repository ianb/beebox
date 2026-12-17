/**
 * `source` card schema: a declaration of something the box reads from a
 * website on a schedule. The card says what to read (a recipe and its
 * params), what a record looks like (a schema name) and what the record list
 * means (`returns`). It holds no records: they live in the store beside it,
 * `<Name>.attach/data/`. Timing lives on a `scheduled-script` card whose
 * command is `bbx source run <Name>`. See plan:web-data-sources (Track B).
 */

import { z } from "zod";
import { body, cardSchema, type InferCardFields } from "../../exports/cards.js";
import { FAILURE_KINDS } from "../../core/sources/result.js";
import { parseDuration } from "../../scheduled-script-duration.js";
import { SOURCE_INSTRUCTIONS } from "./instructions.js";

/**
 * `building`: created and not yet started. It runs and stores records, but
 * its failures alert no one and its watches send nothing, until
 * `bbx source start`. The other states are an active source and its three ends.
 */
const SOURCE_STATUSES = ["building", "active", "stopped", "finished", "gone"] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

const DurationField = z.string().refine(
  (value) => {
    try {
      return parseDuration(value) > 0;
    } catch (_e) {
      return false;
    }
  },
  { message: "a duration such as 30d or 12h" },
);

/** `all`, or an age, a count or both; with both, whichever keeps fewer records. */
const RecordRetentionField = z.union([
  z.literal("all"),
  z.strictObject({ age: DurationField.optional(), count: z.number().int().positive().optional() }).refine((rule) => rule.age !== undefined || rule.count !== undefined, { message: "give age, count or both" }),
]);

const RESPONSES = ["default", "notify", "none"] as const;
export type SourceResponse = (typeof RESPONSES)[number];

export const SourceSchema = cardSchema("source", {
  brief: "A website read on schedule",
  description: "A website the box reads on a schedule: the recipe that reads it, its params, and what its records mean. Records live in the store beside the card",
  category: "authored",
  searchable: false,
  fields: {
    recipe: z.string().min(1),
    params: z.record(z.string(), z.unknown()).optional(),
    schema: z.string().min(1).optional(),
    returns: z.enum(["recent", "full-set"]).optional(),
    ends: z.string().min(1).optional(),
    // How many good reads in a row a record must be absent from before it is gone; two when absent.
    "gone-after": z.number().int().positive().optional(),
    session: z.string().min(1).optional(),
    account: z.string().min(1).optional(),
    // Required: how long a record that left the site is kept is stated on the card, never implied.
    retention: z.strictObject({ records: RecordRetentionField, changes: DurationField.optional(), runs: DurationField.optional() }),
    // `status` is a reserved field name (`cards/reserved-fields.ts`); `operating` says which state this is.
    operating: z.enum(SOURCE_STATUSES).optional(),
    "operating-reason": z.string().optional(),
    // Set by `bbx source start` on a source that was building: a watch passes no change made before this time.
    "active-since": z.string().optional(),
    "on-demand": z.boolean().optional(),
    responses: z.partialRecord(z.enum(FAILURE_KINDS), z.enum(RESPONSES)).optional(),
    body: body(z.string().optional()),
  },
  instructions: SOURCE_INSTRUCTIONS,
});

export type SourceFields = InferCardFields<typeof SourceSchema>;
