/** The file a recorded case is kept in: a `BenchCase` with its checks as data, plus where it came from and what happened. */

import { z } from "zod";
import { JOB_TYPES } from "../types.js";

/** A card the original changed, by what it is and where it is. */
const changedCardSchema = z.object({ type: z.string(), directory: z.string() });
export type ChangedCard = z.infer<typeof changedCardSchema>;

export const caseFileSchema = z.object({
  id: z.string(),
  jobType: z.enum(JOB_TYPES),
  title: z.string(),
  origin: z.literal("recorded"),
  at: z.string(),
  history: z.array(z.object({ from: z.enum(["person", "box"]), text: z.string() })),
  messages: z.array(z.string()),
  files: z.record(z.string(), z.string()),
  silenceExpected: z.boolean(),
  missingEvidence: z.array(z.string()),
  /** The box, and the revision it was at just before the message. */
  box: z.object({ name: z.string(), revision: z.string(), revisionFrom: z.enum(["head-move", "commit-time"]) }),
  /** What the person's page sent beside the words. Pass these with the send, or the snapshot differs from the original's. */
  send: z.object({ channel: z.string().nullable(), openCard: z.string().nullable(), prose: z.string().nullable(), contextDir: z.string() }),
  /** What the box did then. A reference to compare with, not a right answer. */
  original: z.object({
    reply: z.string(),
    commits: z.array(z.object({ revision: z.string(), subject: z.string(), files: z.array(z.string()) })),
    changedFiles: z.array(z.string()),
    tools: z.array(z.string()),
    models: z.array(z.string()),
    durationMs: z.number(),
    interrupted: z.boolean(),
  }),
  /** The mechanical checks (`checks.ts`); null when the original has no full outcome. */
  expected: z.object({ replied: z.boolean(), changedCards: z.array(changedCardSchema) }).nullable(),
});
export type CaseFile = z.infer<typeof caseFileSchema>;
