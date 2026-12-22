/**
 * tRPC router for points selected in figures: `save` keeps a figure's state at
 * the press, for `bbx figure run --at` (plan:figure-point-select). It lands with
 * the chat uploads, so housekeeping sweeps it a week later.
 */
import * as path from "node:path";
import { z } from "zod";
import { FIGURE_INPUTS_MAX_BYTES, FIGURE_STATE_FILE, figureStateIdSchema, figureStatePath, figureStateSchema, inputsBytes, type FigureStateFile } from "../../../shared/figure-point.js";
import { writeFileAtomic } from "../../../lib/atomic-write.js";
import { chatUploadBatchesDir } from "../../../lib/box-tmp.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { authedProcedure, router } from "../procedures.js";

export const figurePointRouter = router({
  /** The page picks the id, so the point can be attached before the save ends. */
  save: authedProcedure
    .input(z.object({
      id: figureStateIdSchema,
      state: figureStateSchema.refine((s) => inputsBytes(s.recording.inputs) <= FIGURE_INPUTS_MAX_BYTES, "The figure's recording is too long to keep."),
    }))
    .mutation(async ({ input, ctx }): Promise<{ path: string }> => {
      const file: FigureStateFile = { ...input.state, savedAt: getBoxTimeISO(ctx.boxRoot) };
      await writeFileAtomic(path.join(chatUploadBatchesDir(ctx.boxRoot), input.id, FIGURE_STATE_FILE), { content: `${JSON.stringify(file)}\n` });
      return { path: figureStatePath(input.id) };
    }),
});
