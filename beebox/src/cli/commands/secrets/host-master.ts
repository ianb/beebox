/**
 * `bbx engine secrets set`, `rm` and `copy-grants` on a unit host: they change
 * the hub user's master store, then the own copy of each box the change
 * reaches. Only root can write those copies, so run as anyone else a command
 * that reaches one refuses before it changes anything.
 */

import * as fs from "node:fs/promises";
import {
  asAccount,
  findUnitBox,
  isUnitHost,
  masterStorePath,
  refreshBoxCopy,
  systemLayout,
  type CopyChange,
  type UnitBox,
  type UnitHostLayout,
} from "../../../core/secrets/box-copy.js";
import { SecretStoreAccessError } from "../../../core/secrets/errors.js";
import { loadSecretStore, secretsFilePath, type SecretStoreData } from "../../../core/secrets/store.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";

/** As root: run a change on the hub user's store and as the hub user. */
export async function asHubUser<T>(layout: UnitHostLayout, change: () => Promise<T>): Promise<T> {
  // `store.ts` reads this on each call; it stays set for the rest of this one-command process.
  process.env.BBX_SECRETS_FILE = await masterStorePath(layout);
  // A host may have no master store yet; its home still names the hub user.
  const owner = await fs.stat(secretsFilePath()).catch((e: unknown) => {
    if (errnoCode(e) === "ENOENT") return fs.stat(layout.hubHome);
    throw e;
  });
  return asAccount(owner, change);
}

/** Where a command's change lands: the master, and the copies it must reach. */
export interface HostMaster {
  /** The master as it was before the change. */
  before: SecretStoreData;
  boxes: { slug: string; box: UnitBox }[];
  onMaster: <T>(change: () => Promise<T>) => Promise<T>;
}

async function loadMaster(): Promise<SecretStoreData> {
  const loaded = await loadSecretStore();
  if (loaded.ok) return loaded.value;
  throw new SecretStoreAccessError({ storePath: secretsFilePath(), detail: loaded.error, refusingWrite: false });
}

/**
 * Find the boxes a change reaches (`slugsOf`, given the master) and refuse when
 * this account cannot write their copies. Anywhere but a unit host there are none.
 */
export async function openHostMaster(opts: {
  command: string;
  slugsOf: (master: SecretStoreData) => string[];
  /** What the refusal says first. Omitted, that nothing changed. */
  soFar?: string | undefined;
  /** Omitted, this machine's real layout. */
  layout?: UnitHostLayout | undefined;
}): Promise<HostMaster> {
  const layout = opts.layout ?? systemLayout();
  const unitHost = await isUnitHost(layout);
  const asRoot = unitHost && layout.uid === 0;
  const onMaster = <T>(change: () => Promise<T>): Promise<T> => (asRoot ? asHubUser(layout, change) : change());
  const before = await onMaster(loadMaster);
  const boxes: HostMaster["boxes"] = [];
  for (const slug of unitHost ? opts.slugsOf(before) : []) {
    const box = await findUnitBox(slug, layout);
    if (box !== null) boxes.push({ slug, box });
  }
  if (boxes.length > 0 && !asRoot) {
    console.error(
      [
        `${opts.soFar ?? "Nothing changed."} This reaches the own key copy of ${boxes.map((b) => `"${b.slug}"`).join(", ")}, which only root can write.`,
        "Run it as root:",
        `  sudo bbx engine secrets ${opts.command}`,
      ].join("\n"),
    );
    process.exit(1);
  }
  return { before, boxes, onMaster };
}

/** The boxes that hold a grant for `name`. */
export function slugsGranted(master: SecretStoreData, name: string): string[] {
  return Object.keys(master.grants).filter((slug) => master.grants[slug]?.[name] !== undefined).toSorted();
}

/** Bring each box's copy up to date. One that fails does not stop the others; the command then ends with `change.onFailure` and the boxes. */
export async function refreshCopies(boxes: HostMaster["boxes"], change: CopyChange & { onFailure?: string }): Promise<void> {
  const failed: string[] = [];
  for (const { slug, box } of boxes) {
    try {
      await refreshBoxCopy({ slug, box, change });
      console.log(`Updated the own key copy of "${slug}".`);
    } catch (e) {
      failed.push(slug);
      console.error(`Could not update the own key copy of "${slug}": ${errorMessage(e)}`);
    }
  }
  if (failed.length === 0) return;
  console.error(`${change.onFailure ?? "The main store is changed, but these boxes still read their old keys:"} ${failed.join(", ")}.`);
  process.exit(1);
}
