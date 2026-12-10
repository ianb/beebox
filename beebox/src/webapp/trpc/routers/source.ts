/**
 * `source.summary`: one web data source at a glance for its card page: the
 * declaration, the open failure, per-target state, record counts and the
 * latest runs (`core/sources/summary.ts`). The source is named by its card's
 * file stem. See plan:web-data-sources (Track E).
 */

import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { SourceNotFoundError } from "../../../core/sources/declare.js";
import { summarizeSource, type SourceSummary } from "../../../core/sources/summary.js";
import { authedProcedure, router } from "../procedures.js";

export const sourceRouter = router({
  summary: authedProcedure
    .input(z.object({ name: z.string().min(1).regex(/^[^/\\]+$/, "a source name is a file name, without a slash") }))
    .query(async ({ input, ctx }): Promise<SourceSummary> => {
      try {
        return await summarizeSource(ctx.boxRoot, input.name);
      } catch (e) {
        if (e instanceof SourceNotFoundError) throw new TRPCError({ code: "NOT_FOUND", message: e.message });
        throw e;
      }
    }),
});
