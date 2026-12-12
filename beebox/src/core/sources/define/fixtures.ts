/**
 * Recorded responses for `bbx source test`. A fixture case is a directory
 * with `responses.json` (URL to a recorded response) and `expect.json` (the
 * result kind and record ids the recipe must produce from them, and what the
 * recipe is given: stored ids, cursor, the time). A URL the
 * case does not list is a network error, so a test never reaches the site.
 * See plan:web-data-sources (Track C).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import type { Transport } from "./fetch.js";

const RecordedSchema = z.strictObject({
  status: z.number().int().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  /** The body inline, or `file`: a file in the case directory. */
  body: z.string().optional(),
  file: z.string().optional(),
});
export const ResponsesSchema = z.record(z.string(), RecordedSchema);

export const ExpectSchema = z.strictObject({
  kind: z.string(),
  /** Record ids in the order returned; omitted for a failure kind. */
  ids: z.array(z.string()).optional(),
  /** Passed to the recipe as the stored ids (id to fingerprint or null), for a case about a later run. */
  known: z.record(z.string(), z.string().nullable()).optional(),
  cursor: z.string().optional(),
  /** The time the recipe is given as `ctx.now`, ISO 8601. Without it the case sees the real time. */
  now: z.iso.datetime().optional(),
  /**
   * Another case of this recipe: every record id both cases return has the
   * same fingerprint in both. For "this noise (a counter, a rotating credit)
   * does not change the page's fingerprint".
   */
  sameFingerprintsAs: z.string().regex(/^[\w.-]+$/).optional(),
});
export type FixtureExpect = z.infer<typeof ExpectSchema>;

class UnrecordedUrlError extends Error {
  constructor(url: string) {
    super(`no recorded response for ${url}`);
    this.name = "UnrecordedUrlError";
  }
}

/** A transport that answers from a fixture case directory. */
export async function fixtureTransport(caseDir: string): Promise<Transport> {
  const responses = ResponsesSchema.parse(JSON.parse(await fs.readFile(path.join(caseDir, "responses.json"), "utf8")));
  return async (url) => {
    const recorded = responses[url];
    if (recorded === undefined) throw new UnrecordedUrlError(url);
    const status = recorded.status ?? 200;
    const body = recorded.file === undefined ? (recorded.body ?? "") : await fs.readFile(path.join(caseDir, recorded.file), "utf8");
    const response = new Response(status === 304 || status === 204 ? null : body, { status, headers: recorded.headers ?? {} });
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
}
