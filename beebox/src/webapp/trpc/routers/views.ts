/**
 * tRPC router for box-authored views.
 *
 * `resolveRef` backs the card-aware view widgets (CardLink/CardRef): it
 * resolves a `cardRef` written in a view to the target card's
 * title/type/existence so the widget can show the title and a missing-state
 * marker. The widgets call it through the view-host context's `useResolvedRef`,
 * never directly.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { router, publicProcedure } from "../procedures.js";
import { listViews } from "../../views/compiler/compile.js";
import { listViewErrors, recordViewError, VIEW_ERROR_KINDS } from "../../views/view-errors.js";
import { resolveContainedRef } from "../../../core/ref-exists.js";
import { realpathContained } from "../../../lib/box-containment.js";
import { typeFromFilename } from "../../../core/card-io.js";
import { titleFromFilename } from "../../../shared/card-name.js";
import { readCardTitle } from "../../../core/frontmatter-field.js";

export interface ResolvedRef {
  /** Box-relative path the ref resolved to. */
  path: string;
  /** Display title: frontmatter `title`, else filename-derived. */
  title: string;
  /** Card type from the filename (`Foo.<type>.card`), or "" for non-cards. */
  type: string;
  /** Whether the target exists on disk inside the box. */
  exists: boolean;
}

export const viewsRouter = router({
  /** List all box-authored views (slug, name, rendered card types). */
  list: publicProcedure.query(({ ctx }) => {
    return listViews(ctx.boxRoot);
  }),

  /** A page reports an error a view hit in it (`frontend/src/lib/view-error-report.ts`). */
  reportError: publicProcedure
    .input(
      z.object({
        slug: z.string().regex(/^[^/\\]{1,200}$/),
        /** The `?v=` the page loaded the view's module with. */
        version: z.string().max(40),
        kind: z.enum(VIEW_ERROR_KINDS),
        message: z.string().max(4000),
        /** The error's stack and React's component stack; read for its positions, not kept. */
        stack: z.string().max(20_000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await recordViewError(ctx.boxRoot, input);
      return { ok: true };
    }),

  /** What is wrong with each view now: it does not load, or it threw in a browser. */
  errors: publicProcedure
    .input(z.object({ slug: z.string().optional() }))
    .query(({ ctx, input }) => listViewErrors(ctx.boxRoot, input.slug)),

  resolveRef: publicProcedure
    .input(
      z.object({
        ref: z.string(),
        /** Box-relative path the ref is written relative to ("" = box root). */
        basePath: z.string().default(""),
      }),
    )
    .query(async ({ ctx, input }): Promise<ResolvedRef> => {
      // Strip any `?view=…&zoom` query: only the path portion addresses a file.
      const qIdx = input.ref.indexOf("?");
      const refPath = qIdx === -1 ? input.ref : input.ref.slice(0, qIdx);

      // The resolver needs a *file* fromPath (it takes the dirname); a
      // placeholder basename under basePath's dir gives box-root resolution
      // when basePath is empty, and document-relative resolution otherwise.
      // resolveContainedRef also does the containment guard: a `..`-laden ref
      // must not let this endpoint stat (and report the existence of) files
      // outside the box. An escape is treated as a missing target — the same
      // surface a broken ref gets.
      const fromPath = path.join(ctx.boxRoot, input.basePath || "_");
      const contained = resolveContainedRef({ ref: refPath, fromPath, boxRoot: ctx.boxRoot });
      if (contained === null) {
        console.warn(`views.resolveRef: ref "${refPath}" (base "${input.basePath}") escapes the box`);
        return { path: refPath, title: titleFromFilename(refPath), type: typeFromFilename(refPath) ?? "", exists: false };
      }
      // `stat` follows symlinks; realpath-verify so this endpoint can't report
      // the existence/title of an out-of-box file reached via an in-box symlink.
      const safe = await realpathContained(ctx.boxRoot, contained);
      if (safe === null) {
        console.warn(`views.resolveRef: ref "${refPath}" (base "${input.basePath}") resolves outside the box via symlink`);
        return { path: refPath, title: titleFromFilename(refPath), type: typeFromFilename(refPath) ?? "", exists: false };
      }
      const abs = path.join(ctx.boxRoot, safe);
      const relPath = safe;

      let exists = false;
      try {
        await fs.stat(abs);
        exists = true;
      } catch (_e) {
        // ENOENT (and any other stat failure) → the widget renders a "(missing)"
        // marker; `bbx validate` is the channel that explains *why*.
        exists = false;
      }

      const fmTitle = exists ? await readCardTitle(abs) : null;
      return {
        path: relPath,
        title: fmTitle ?? titleFromFilename(refPath),
        type: typeFromFilename(refPath) ?? "",
        exists,
      };
    }),
});
