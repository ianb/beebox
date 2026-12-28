/**
 * `bbx secrets copy-grants` and `bbx secrets export-box`: the subcommands that
 * `deploy/add-box.sh` runs to provision a box, kept apart from the daily ones.
 */

import { Command } from "commander";
import { systemLayout, unitBoxSlug, type UnitHostLayout } from "../../../core/secrets/box-copy.js";
import { copyBoxGrants } from "../../../core/secrets/lifecycle.js";
import { exportBoxStore } from "../../../core/secrets/export-box.js";
import { failWith, refuseIfUnconfirmedAgent, resolveSlugArgument } from "../../lib/secrets-guard.js";
import { openHostMaster, refreshCopies } from "./host-master.js";

const AGENT_CONFIRMED_HELP =
  "Proceed even though this looks like an agent session — only when a human explicitly asked";

export async function runCopyGrants(opts: {
  fromBoxOrRoot: string;
  toBoxOrRoot: string;
  agentConfirmed?: boolean | undefined;
  /** Change the master only: `deploy/add-box.sh` installs the box's copy itself. */
  refresh?: boolean | undefined;
  /** Omitted, this machine's real layout. */
  layout?: UnitHostLayout | undefined;
}): Promise<void> {
  refuseIfUnconfirmedAgent({ action: "copy one box's grants to another", agentConfirmed: opts.agentConfirmed });
  try {
    const layout = opts.layout ?? systemLayout();
    const fromSlug = unitBoxSlug(opts.fromBoxOrRoot, layout) ?? await resolveSlugArgument(opts.fromBoxOrRoot);
    const toSlug = unitBoxSlug(opts.toBoxOrRoot, layout) ?? await resolveSlugArgument(opts.toBoxOrRoot);
    if (fromSlug === toSlug) {
      console.error(`"${fromSlug}" is both the source and the target — nothing to copy.`);
      process.exit(1);
    }
    const master = await openHostMaster({
      command: `copy-grants ${fromSlug} ${toSlug}${opts.agentConfirmed === true ? " --agent-confirmed" : ""}`,
      slugsOf: () => (opts.refresh === false ? [] : [toSlug]),
      layout,
    });
    const result = await master.onMaster(() => copyBoxGrants({ fromSlug, toSlug }));
    if (!result.sourceHadGrants) {
      // The exact phrase `deploy/add-box.sh` greps for to decide whether this
      // machine predates the store. Keep the two in step.
      console.log(`Nothing copied: "${fromSlug}" has no grants at all.`);
    } else if (result.copied.length === 0) {
      console.log(`Nothing copied: every grant "${fromSlug}" holds is single-box.`);
    }
    for (const grant of result.copied) {
      console.log(`Granted "${grant.name}" to "${toSlug}" with ${grant.access} access (from "${fromSlug}").`);
    }
    for (const skip of result.skipped) {
      console.log(`Skipped "${skip.name}" — ${skip.reason}.`);
    }
    const names = result.copied.map((grant) => grant.name);
    if (names.length > 0) await refreshCopies(master.boxes, { take: names, regrant: names });
  } catch (e) {
    failWith(e);
  }
}

export const copyGrantsCommand = new Command("copy-grants")
  .description("Give one box the same grants another box holds (single-box secrets are skipped)")
  .argument("<from>", "Source box slug or box root path")
  .argument("<to>", "Target box slug or box root path")
  .option("--no-refresh", "Change the master store only (deploy/add-box.sh installs the box's copy itself)")
  .option("--agent-confirmed", AGENT_CONFIRMED_HELP);

copyGrantsCommand.action(async (fromBoxOrRoot: string, toBoxOrRoot: string) => {
  await runCopyGrants({ fromBoxOrRoot, toBoxOrRoot, ...copyGrantsCommand.opts<{ agentConfirmed?: boolean; refresh?: boolean }>() });
});

/**
 * `bbx engine secrets export-box <slug>` — one box's share of the store, as a
 * store of its own, on stdout. The ONE verb that prints values: it exists for
 * the unit-host migration and `deploy/add-box.sh`, which redirect it into the
 * box user's 0600 store (`core/secrets/export-box.ts`). Refused in an agent
 * session without `--agent-confirmed`, like every other verb that moves a
 * credential.
 */
export const exportBoxCommand = new Command("export-box")
  .description("Print one box's granted secrets and publish records as a store of its own (values included)")
  .argument("<slug>", "Box slug")
  .option("--agent-confirmed", AGENT_CONFIRMED_HELP);

exportBoxCommand.action(async (slug: string) => {
  const { agentConfirmed } = exportBoxCommand.opts<{ agentConfirmed?: boolean }>();
  refuseIfUnconfirmedAgent({ action: `export box "${slug}"'s secrets`, agentConfirmed });
  const share = await exportBoxStore(slug);
  process.stdout.write(`${JSON.stringify(share, null, 2)}\n`);
});
