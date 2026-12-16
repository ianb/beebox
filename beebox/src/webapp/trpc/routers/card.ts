import { z } from "zod";
import * as fs from "node:fs/promises";
import { TRPCError } from "@trpc/server";
import { router, publicProcedure, authedProcedure } from "../procedures.js";
import { editableFrontmatterDocument, renderFrontmatterDocument, splitCardContent, type CardSchema } from "../../../exports/cards.js";
import { isRecord } from "../../../shared/is-record.js";
import { parseCardText, typeFromFilename } from "../../../core/card-io.js";
import { createCardSchemaMap } from "../../../schemas.js";
import { summarize } from "../../../core/loader-registry.js";
import { resolveCardPath } from "../card-path.js";
import { parseYaml } from "../../../lib/read-yaml.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { findInboundCardRefs } from "../../../core/find-inbound-card-refs.js";
import { commitTrashReceipt, moveCardsToTrash } from "../../../core/commands/trash/command.js";
import { rollbackTrashReceipt } from "../../../core/chat/session/delete/trash-recovery.js";
import { createCollectorContext } from "../../../core/command-runner.js";
import { ThemeChoiceSchema, validateThemeChoice } from "../../../shared/card-theme/core.js";
import { withCardLock } from "../../../lib/card-lock.js";
import { writeFileAtomic } from "../../../lib/atomic-write.js";
import { stageAndCommitPaths } from "../../../lib/git/core/operations.js";
import { MovedCardRecoveryCauseError } from "../../../core/moved-card-recovery.js";
import { resolveMovedCardPath } from "../../../core/moved-card-forwarding.js";
import type { EffectiveLevel } from "../../../shared/prominence.js";
import type { BoxNamespaceAccessMode } from "../../../lib/box-namespace-resolve.js";
import { readCompositionFile, writeCompositionFile } from "../../../core/composition-file.js";
import { resolveCompositionFile } from "../../../core/composition-resolve.js";

/**
 * The two schema facts the card faces need: whether the type has a body field
 * (its other fields then belong in Properties, not on the front) and the type's
 * default prominence (so Properties can say what an absent `prominence:` means).
 */
export interface CardSchemaFacts {
  hasBodyField: boolean;
  defaultProminence: EffectiveLevel;
}

export interface FrontmatterCardResponse {
  path: string;
  kind: "frontmatter";
  type: string;
  frontmatter: Record<string, unknown> | undefined;
  body: string | undefined;
  /**
   * File lines before `body` (the frontmatter block and its fences), from the
   * same `splitCardContent` the todo collector uses, so a rendered todo can
   * compute the file-line locator a write addresses (`shared/todo-locators.ts`).
   */
  bodyLineOffset: number;
  validationError: string | undefined;
  /** `null` when the card did not parse against a schema (see `validationError`). */
  schema: CardSchemaFacts | null;
  /**
   * The card's summary line (`FileSummary.detail`, from its type's
   * `summarize`), shown under the title. Absent when the type writes none or
   * the card did not parse.
   */
  detail?: string;
}

function loadFrontmatterCard(input: {
  raw: string;
  source: string;
  type: string;
  cardSchemas: Map<string, CardSchema>;
}): FrontmatterCardResponse {
  const { raw, source, type, cardSchemas } = input;
  let frontmatter: Record<string, unknown> | undefined;
  let body: string | undefined;
  let validationError: string | undefined;
  let schema: CardSchemaFacts | null = null;
  let detail: string | undefined;

  try {
    const parsed = parseCardText(raw, { source, schemas: cardSchemas, type });
    schema = { hasBodyField: parsed.schema.bodyFieldName !== null, defaultProminence: parsed.schema.defaultProminence };
    detail = summarize({ path: source, fields: parsed.fields, type }, cardSchemas).detail;
    const fields = { ...parsed.fields };
    if (parsed.schema.bodyFieldName !== null) {
      const bodyValue = fields[parsed.schema.bodyFieldName];
      body = typeof bodyValue === "string" ? bodyValue : parsed.rawBody;
      delete fields[parsed.schema.bodyFieldName];
    } else {
      body = parsed.rawBody;
    }
    delete fields["type"];
    frontmatter = fields;
  } catch (e) {
    validationError = errorMessage(e);
    // Still surface what we can — split the file and parse YAML loosely.
    const split = splitCardContent(raw);
    body = split.body;
    try {
      const fm: unknown = parseYaml(split.frontmatterText);
      if (isRecord(fm)) {
        frontmatter = fm;
      }
    } catch (_e) {
      // YAML itself is malformed — leave frontmatter undefined.
    }
  }

  return {
    path: source,
    kind: "frontmatter",
    type,
    bodyLineOffset: splitCardContent(raw).lineOffset,
    frontmatter,
    body,
    validationError,
    schema,
    ...(detail === undefined ? {} : { detail }),
  };
}

/** A doc card's resolved path; compositions live only in doc cards. */
async function resolveDocCardPath(input: { boxRoot: string; inputPath: string; mode: BoxNamespaceAccessMode }) {
  const resolved = await resolveCardPath(input);
  if (typeFromFilename(resolved.relPath) !== "doc") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "A composition can only be in a doc card" });
  }
  return resolved;
}

/** Runs a read of the card file, turning a missing file into `NOT_FOUND`. */
const ResolveRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["accept-joiners", "keep-checks", "remove-notes"]) }),
  z.object({ action: z.enum(["keep-check", "remove-note", "keep-edit"]), index: z.number().int().nonnegative() }),
]);

async function onCardFile<T>(relPath: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (errorMessage(error).includes("ENOENT")) throw new TRPCError({ code: "NOT_FOUND", message: `Card not found: ${relPath}` });
    throw error;
  }
}

export const cardRouter = router({
  get: publicProcedure
    .input(z.object({ path: z.string().min(1), recoverMoved: z.boolean().optional() }))
    .query(async ({ input, ctx }) => {
      // Accept either ref form (a leading-slash ref or the canonical box-relative
      // path) but normalize to canonical so the security check, the read, and the
      // returned `path` are all consistent. See src/shared/box-path.ts.
      const { relPath, fullPath } = await resolveCardPath({ boxRoot: ctx.boxRoot, inputPath: input.path, mode: "read" });

      // Security: `input.path` arrives from the client (and now from the chat
      // `?card=` deep-link a card-page click writes). `resolveCardPath` above
      // already confirmed the resolved path stays inside the box AND inside
      // the box namespace (Track B, `plan:one-root-box-layout`) —
      // mirrors the `/api/files` boundary guard.
      let raw: string | null = null;
      try {
        raw = await fs.readFile(fullPath, "utf-8");
      } catch (e) {
        const msg = errorMessage(e);
        if (msg.includes("ENOENT") || msg.includes("no such file")) {
          // `relPath` here is already canonical (area-prefixed) — a bare
          // display-form path never reaches this point at all; it's refused
          // earlier by `resolveCardPath` (with the "did you mean" suggestion
          // attached there instead — see its doc comment).
          const moved = input.recoverMoved === true
            ? await resolveMovedCardPath({ boxRoot: ctx.boxRoot, missingPath: relPath })
            : { kind: "not-moved" as const };
          throw new TRPCError({
            code: "NOT_FOUND",
            message: `Card not found: ${relPath}`,
            cause: moved.kind === "moved" ? new MovedCardRecoveryCauseError(moved.path) : undefined,
          });
        }
        throw new TRPCError({ code: "BAD_REQUEST", message: msg });
      }

      const split = splitCardContent(raw);
      const fileType = typeFromFilename(relPath);
      if (split.hasFrontmatter && fileType !== undefined) {
        // loadFrontmatterCard is robust to an unregistered/invalid schema: it
        // surfaces what it can (loose YAML + body) with a validationError, so a
        // box-local-typed or drifted card still renders.
        const cardSchemas = await createCardSchemaMap(ctx.boxRoot);
        return loadFrontmatterCard({ raw, source: relPath, type: fileType, cardSchemas });
      }

      // Not a typed frontmatter card. Every real `.card` is frontmatter now, so
      // this is a malformed or partially-written file — surface its raw text
      // rather than failing, so the viewer can still show something.
      return {
        path: relPath,
        kind: "frontmatter" as const,
        type: fileType ?? "",
        frontmatter: undefined,
        body: split.hasFrontmatter ? split.body : raw,
        bodyLineOffset: split.lineOffset,
        validationError: split.hasFrontmatter ? undefined : "Card has no frontmatter block",
        schema: null,
      };
    }),

  inboundRefs: publicProcedure
    .input(z.object({ path: z.string().min(1) }))
    .query(async ({ input, ctx }) => {
      const { relPath } = await resolveCardPath({ boxRoot: ctx.boxRoot, inputPath: input.path, mode: "read" });
      return findInboundCardRefs({ boxRoot: ctx.boxRoot, cardPath: relPath });
    }),

  setTheme: authedProcedure
    .input(z.object({
      path: z.string().min(1),
      theme: ThemeChoiceSchema.nullable(),
    }))
    .mutation(async ({ input, ctx }) => {
      if (input.theme !== null) {
        const checked = validateThemeChoice(input.theme, "theme");
        if (checked.problem !== null) {
          throw new TRPCError({ code: "BAD_REQUEST", message: checked.problem.message });
        }
      }
      const { relPath, fullPath } = await resolveCardPath({
        boxRoot: ctx.boxRoot,
        inputPath: input.path,
        mode: "write",
      });
      if (typeFromFilename(relPath) === undefined) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Theme selection applies only to card files" });
      }
      const saved = await withCardLock(fullPath, async () => {
        let raw: string;
        try {
          raw = await fs.readFile(fullPath, "utf-8");
        } catch (error) {
          if (errorMessage(error).includes("ENOENT")) {
            throw new TRPCError({ code: "NOT_FOUND", message: `Card not found: ${relPath}` });
          }
          throw error;
        }
        const split = splitCardContent(raw);
        if (!split.hasFrontmatter) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Card has no frontmatter block" });
        }
        const document = editableFrontmatterDocument(split.frontmatterText);
        if (document === null) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Card frontmatter is not a valid YAML mapping" });
        }
        if (input.theme === null) document.delete("theme");
        else document.set("theme", input.theme);
        const content = renderFrontmatterDocument(document, split.body);
        await writeFileAtomic(fullPath, { content });
        try {
          const commit = await stageAndCommitPaths(ctx.boxRoot, {
            paths: [relPath],
            message: input.theme === null ? `Clear card theme: ${relPath}` : `Set card theme: ${relPath}`,
            trailers: { "Source": "webapp", "Endpoint": "card.setTheme" },
          });
          return { commit, commitWarning: null };
        } catch (_error) {
          return { commit: null, commitWarning: "Saved, but the Git commit failed." };
        }
      });
      ctx.eventBus.emitTransient("file-change", {
        event: "change",
        path: relPath,
        timestamp: new Date().toISOString(),
      });
      return { theme: input.theme, ...saved };
    }),

  readComposition: publicProcedure
    .input(z.object({ path: z.string().min(1) }))
    .query(async ({ input, ctx }) => {
      const { relPath, fullPath } = await resolveDocCardPath({ boxRoot: ctx.boxRoot, inputPath: input.path, mode: "read" });
      return onCardFile(relPath, () => readCompositionFile(fullPath));
    }),

  /**
   * Autosave (`commit: false`) and Save (`commit: true`) of the composition
   * text. A stale `baseRegionHash` returns `status: "conflict"` with the
   * current region so the editor can merge; nothing is written.
   */
  writeComposition: authedProcedure
    .input(z.object({ path: z.string().min(1), baseRegionHash: z.string().min(1), text: z.string(), commit: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const { relPath, fullPath } = await resolveDocCardPath({ boxRoot: ctx.boxRoot, inputPath: input.path, mode: "write" });
      const result = await withCardLock(fullPath, async () => {
        const written = await onCardFile(relPath, () => writeCompositionFile(fullPath, input));
        if (written.status !== "written" || !input.commit) return { ...written, commit: null, commitWarning: null };
        // Commits whatever of this card differs from HEAD, so a Save after an
        // autosave of the same text still commits; `null` when nothing differs.
        try {
          const commit = await stageAndCommitPaths(ctx.boxRoot, {
            paths: [relPath],
            message: `Save composition: ${relPath}`,
            trailers: { "Source": "webapp", "Endpoint": "card.writeComposition", "Composition-Save": "person" },
          });
          return { ...written, commit, commitWarning: null };
        } catch (_error) {
          return { ...written, commit: null, commitWarning: "Saved, but the Git commit failed." };
        }
      });
      if (result.status === "problem") {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: result.where === "file"
            ? `The card's composition cannot be edited (${result.problem})`
            : `The text would break the composition (${result.problem}); nothing was written`,
        });
      }
      if (result.status === "conflict") return { status: result.status, text: result.text, regionHash: result.regionHash };
      if (result.changed) {
        ctx.eventBus.emitTransient("file-change", { event: "change", path: relPath, timestamp: new Date().toISOString() });
      }
      return { status: result.status, regionHash: result.regionHash, commit: result.commit, commitWarning: result.commitWarning };
    }),

  /**
   * A resolve action from Copy's list or the editor's marks menu: commit the
   * person's pending edits, then the edit alone
   * (`plan:composition-copy-and-accept-all`). Every outcome is a status the
   * caller shows; nothing here throws for a stale or refused edit.
   */
  resolveComposition: authedProcedure
    .input(z.object({ path: z.string().min(1), baseRegionHash: z.string().min(1), request: ResolveRequestSchema }))
    .mutation(async ({ input, ctx }) => {
      const { relPath, fullPath } = await resolveDocCardPath({ boxRoot: ctx.boxRoot, inputPath: input.path, mode: "write" });
      const result = await withCardLock(fullPath, () => onCardFile(relPath, () => resolveCompositionFile(
        { boxRoot: ctx.boxRoot, relPath, fullPath },
        { baseRegionHash: input.baseRegionHash, request: input.request },
      )));
      if (result.status === "resolved" || ("committedEdits" in result && result.committedEdits !== null)) {
        ctx.eventBus.emitTransient("file-change", { event: "change", path: relPath, timestamp: new Date().toISOString() });
      }
      return result;
    }),

  trash: publicProcedure
    .input(z.object({ path: z.string().min(1), allowDanglingRefs: z.boolean().default(false) }))
    .mutation(async ({ input, ctx }) => {
      const { relPath } = await resolveCardPath({ boxRoot: ctx.boxRoot, inputPath: input.path, mode: "write" });
      const { referrers } = await findInboundCardRefs({ boxRoot: ctx.boxRoot, cardPath: relPath });
      if (referrers.length > 0 && !input.allowDanglingRefs) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `${String(referrers.length)} file${referrers.length === 1 ? "" : "s"} link to this card`,
          cause: referrers,
        });
      }
      const { ctx: commandContext } = createCollectorContext(ctx.boxRoot);
      const receipt = await moveCardsToTrash(commandContext, [relPath]);
      let commit: string | null;
      try {
        commit = await commitTrashReceipt(ctx.boxRoot, {
          receipt,
          reason: "trashed from card view",
        });
      } catch (error) {
        await rollbackTrashReceipt(ctx.boxRoot, receipt);
        throw error;
      }
      const move = receipt.moves.at(0);
      if (move === undefined) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Card was not trashed" });
      ctx.eventBus.emitTransient("file-change", {
        event: "unlink",
        path: relPath,
        timestamp: new Date().toISOString(),
      });
      return { move, commit, referrers };
    }),
});
