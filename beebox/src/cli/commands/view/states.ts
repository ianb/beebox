/**
 * `bbx view states <slug>`: print the page path that opens each state a view
 * declares in its `checkStates` export, for `bbx browser open` and
 * `bbx browser screenshot --card` (plan:view-declared-check-states).
 *
 * The path is `/views/<card path>?<params>`, with `view=<slug>` when another view
 * is the type's default (`shared/page-views.ts`). The other query keys reach
 * the view as `params` (frontend `lib/view-url.ts`).
 */

import { Command } from "commander";
import { requireBoxRoot } from "../../../lib/paths/core.js";
import { listViews } from "../../../webapp/views/compiler/compile.js";
import type { DeclaredCheckState, ViewMeta } from "../../../core/views/types.js";
import { pageViewsFor } from "../../../shared/page-views.js";
import { cardTypeFromName } from "../../../shared/card-name.js";
import { errorMessage } from "../../../shared/error-guards.js";

/** The page path that opens `state` of view `slug`, or why the app would show another view. */
function statePagePath({ slug, state, views }: { slug: string; state: DeclaredCheckState; views: readonly ViewMeta[] }): string {
  const type = cardTypeFromName(state.path);
  const { preferred, others } = type === undefined ? { preferred: null, others: [] } : pageViewsFor(views, type);
  const isPreferred = preferred?.slug === slug;
  if (!isPreferred && !others.some((view) => view.slug === slug)) return `(view ${slug} does not render ${type ?? "this"} cards; nothing to open)`;
  const cardPath = state.path.split("/").map((part) => encodeURIComponent(part)).join("/");
  const query = new URLSearchParams({ ...(isPreferred ? {} : { view: slug }), ...state.params }).toString();
  return query === "" ? `/views/${cardPath}` : `/views/${cardPath}?${query}`;
}

export const viewStatesCommand = new Command("states")
  .description("Print the page path that opens each state the view declares in checkStates")
  .argument("<slug>", "View slug (the views/<slug>.tsx basename)")
  .action(async (slug: string) => {
    try {
      const boxRoot = await requireBoxRoot();
      const views = await listViews(boxRoot);
      const view = views.find((v) => v.slug === slug);
      const problem = view === undefined ? `no view ${slug} in this box` : view.metadataError === undefined ? null : `view ${slug}: invalid metadata export ${view.metadataError}`;
      if (view === undefined || problem !== null) {
        process.stderr.write(`Error: ${problem ?? ""}\n`);
        process.exitCode = 1;
        return;
      }
      for (const state of view.checkStates) process.stdout.write(`${state.name}  ${statePagePath({ slug, state, views })}\n`);
    } catch (error) {
      process.stderr.write(`Error: ${errorMessage(error)}\n`);
      process.exitCode = 1;
    } finally {
      await (await import("esbuild")).stop();
    }
  });
