/**
 * `bbx engine secrets grant` and `revoke`. On a unit host each box reads its
 * own copy of the store, so a change to the master is also written to that
 * copy. That takes root: run as anyone else, the command changes the master,
 * prints the one command that finishes the job, and exits non-zero.
 */

import * as fs from "node:fs/promises";
import { errnoCode } from "../../../shared/error-guards.js";
import {
  asAccount,
  findUnitBox,
  masterStorePath,
  refreshBoxCopy,
  systemLayout,
  unitBoxSlug,
  type UnitBox,
  type UnitHostLayout,
} from "../../../core/secrets/box-copy.js";
import { SecretGrantNotFoundError } from "../../../core/secrets/errors.js";
import { grantSecret, revokeSecret } from "../../../core/secrets/lifecycle.js";
import { secretAccessLevelSchema, secretsFilePath, type SecretAccessLevel } from "../../../core/secrets/store.js";
import { failWith, refuseIfUnconfirmedAgent, resolveSlugArgument } from "../../lib/secrets-guard.js";

interface GrantChange {
  boxOrRoot: string;
  name: string;
  agentConfirmed?: boolean | undefined;
  /** Change the master only: `deploy/add-box.sh` installs the box's copy itself. */
  refresh?: boolean | undefined;
  /** Omitted, this machine's real layout. */
  layout?: UnitHostLayout | undefined;
}

function parseAccess(raw: string | undefined): SecretAccessLevel {
  const parsed = secretAccessLevelSchema.safeParse(raw ?? "server");
  if (parsed.success) return parsed.data;
  console.error(`Unknown access level "${String(raw)}" — use "server" (default) or "agent".`);
  process.exit(1);
}

interface Target {
  slug: string;
  /** Set when this box has its own copy to bring up to date. */
  box: UnitBox | null;
  layout: UnitHostLayout;
}

async function resolveTarget(opts: GrantChange): Promise<Target> {
  const layout = opts.layout ?? systemLayout();
  const slug = unitBoxSlug(opts.boxOrRoot, layout) ?? await resolveSlugArgument(opts.boxOrRoot);
  const box = opts.refresh === false ? null : await findUnitBox(slug, layout);
  return { slug, box, layout };
}

/** Run a master-store change; as root on a unit host, on the hub user's store and as the hub user. */
async function onMaster<T>(target: Target, change: () => Promise<T>): Promise<T> {
  if (target.box === null || target.layout.uid !== 0) return change();
  // `store.ts` reads this on each call; it stays set for the rest of this one-command process.
  process.env.BBX_SECRETS_FILE = await masterStorePath(target.layout);
  // A host may have no master store yet; its home still names the hub user.
  const owner = await fs.stat(secretsFilePath()).catch((e: unknown) => {
    if (errnoCode(e) === "ENOENT") return fs.stat(target.layout.hubHome);
    throw e;
  });
  return asAccount(owner, change);
}

/** The box's copy is still the old one and only root can write it: name the command, and fail. */
function needsRoot(slug: string, command: string): never {
  console.error(
    [
      `The box "${slug}" still reads its old copy of its keys: only root can write it.`,
      "Run this to finish:",
      `  sudo bbx engine secrets ${command}`,
    ].join("\n"),
  );
  process.exit(1);
}

export async function runGrantSecret(opts: GrantChange & { access?: string | undefined }): Promise<void> {
  refuseIfUnconfirmedAgent({ action: "grant a secret to a box", agentConfirmed: opts.agentConfirmed });
  const access = parseAccess(opts.access);
  let target: Target;
  try {
    target = await resolveTarget(opts);
    const { slug, box, layout } = target;
    await onMaster(target, () => grantSecret({ slug, name: opts.name, access }));
    console.log(`Granted "${opts.name}" to "${slug}" with ${access} access.`);
    if (box !== null && layout.uid === 0) {
      await refreshBoxCopy({ slug, box });
      console.log("Updated the box's own copy of its keys.");
    }
  } catch (e) {
    failWith(e);
  }
  if (target.box !== null && target.layout.uid !== 0) {
    const confirmed = opts.agentConfirmed === true ? " --agent-confirmed" : "";
    needsRoot(target.slug, `grant ${target.slug} ${opts.name} --access ${access}${confirmed}`);
  }
}

export async function runRevokeSecret(opts: GrantChange): Promise<void> {
  refuseIfUnconfirmedAgent({ action: "revoke a grant", agentConfirmed: opts.agentConfirmed });
  let target: Target;
  try {
    target = await resolveTarget(opts);
    const { slug, box, layout } = target;
    let missing: SecretGrantNotFoundError | null = null;
    try {
      await onMaster(target, () => revokeSecret({ slug, name: opts.name }));
    } catch (e) {
      // The master may already be revoked (the run without root) while the box's copy still holds it.
      if (!(e instanceof SecretGrantNotFoundError) || box === null || layout.uid !== 0) throw e;
      missing = e;
    }
    if (box !== null && layout.uid === 0) {
      const { dropped } = await refreshBoxCopy({ slug, box, drop: opts.name });
      if (missing !== null && !dropped) throw missing;
    }
    console.log(`Revoked "${opts.name}" from "${slug}".`);
  } catch (e) {
    failWith(e);
  }
  if (target.box !== null && target.layout.uid !== 0) {
    const confirmed = opts.agentConfirmed === true ? " --agent-confirmed" : "";
    needsRoot(target.slug, `revoke ${target.slug} ${opts.name}${confirmed}`);
  }
}
