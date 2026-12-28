/**
 * A unit host box's own copy of the secret store, refreshed from the host
 * (`bbx engine secrets grant` / `revoke` run as root). The box's store is
 * `0600` under its own home, so only root can reach it; root writes it *as the
 * box user*, so a link planted in that home reaches nothing the box could not.
 * `deploy/add-box.sh` installs the first copy, with the same keep rule.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../shared/error-guards.js";
import { onUnitHost } from "../../lib/unit-host.js";
import { boxShareOf } from "./export-box.js";
import { loadSecretStore, mutateSecretStore, secretsFilePath, type SecretStoreData } from "./store.js";
import { SecretStoreAccessError } from "./errors.js";

/** Where a unit host keeps things, and who is running; tests point these at a temp tree. */
export interface UnitHostLayout {
  boxesRoot: string;
  hubHome: string;
  uid: number | undefined;
}

export function systemLayout(): UnitHostLayout {
  return { boxesRoot: "/var/lib/beebox", hubHome: "/home/beebox", uid: process.getuid?.() };
}

interface Ids {
  uid: number;
  gid: number;
}

export interface UnitBox extends Ids {
  home: string;
}

/**
 * The box's account, when this machine gives it a copy of the store: a unit
 * host, seen from outside the box's own unit. The owner is read off the home
 * directory, whose entry in the root-owned boxes directory the box cannot swap.
 */
export async function findUnitBox(slug: string, layout: UnitHostLayout): Promise<UnitBox | null> {
  if (onUnitHost() || !/^[\da-z][\da-z-]*$/.test(slug)) return null;
  const home = path.join(layout.boxesRoot, slug);
  try {
    const stat = await fs.lstat(home);
    return stat.isDirectory() ? { home, uid: stat.uid, gid: stat.gid } : null;
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

/**
 * The slug of a box root on a unit host, `<boxesRoot>/<slug>/box`, or null. The
 * general rule names it `box`: it knows this layout only inside a box's unit.
 */
export function unitBoxSlug(boxRoot: string, layout: UnitHostLayout): string | null {
  const home = path.dirname(path.resolve(boxRoot));
  return path.basename(path.resolve(boxRoot)) === "box" && path.dirname(home) === path.resolve(layout.boxesRoot) ? path.basename(home) : null;
}

/** The hub user's master store, as `deploy/add-box.sh` finds it: root's own `HOME` holds a different one. */
export async function masterStorePath(layout: UnitHostLayout): Promise<string> {
  // Read live, as `store.ts` does: `withStoreAt` and `grants.ts` set it during the run.
  const override = process.env.BBX_SECRETS_FILE;
  if (override !== undefined && override !== "") return override;
  let env = "";
  try {
    env = await fs.readFile(path.join(layout.hubHome, ".env"), "utf-8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
  }
  const named = /^BBX_SECRETS_FILE=(.+)$/m.exec(env)?.[1];
  return named ?? path.join(layout.hubHome, ".config", "beebox", "secrets.json");
}

/**
 * Run `fn` with another account's effective ids when this process is root, so
 * the files it writes stay that account's. Otherwise `fn` runs as it is.
 */
export async function asAccount<T>(ids: Ids, fn: () => Promise<T>): Promise<T> {
  if (process.getuid?.() !== 0 || ids.uid === 0) return fn();
  const groups = process.getgroups?.() ?? [];
  process.setgroups?.([ids.gid]);
  process.setegid?.(ids.gid);
  process.seteuid?.(ids.uid);
  try {
    return await fn();
  } finally {
    process.seteuid?.(0);
    process.setegid?.(0);
    process.setgroups?.(groups);
  }
}

/** `own`'s records whose key the master does not hold: the box made them itself. */
function onlyInBox<T>(own: Record<string, T> | undefined, master: Record<string, T> | undefined): Record<string, T> {
  return Object.fromEntries(Object.entries(own ?? {}).filter(([key]) => !Object.hasOwn(master ?? {}, key)));
}

/**
 * The master's share for `slug`, plus what the box saved on its own Admin page
 * (values, grants and publish records the master does not hold), minus the
 * grant for `drop`, the revoked name. A value the master does not hold stays,
 * also under a name the master uses for another key: this may be its only copy.
 */
function mergedCopy(opts: { master: SecretStoreData; box: SecretStoreData; slug: string; drop: string | undefined }): SecretStoreData {
  const { master, box, slug, drop } = opts;
  const share = boxShareOf(master, slug);
  const secrets = { ...share.secrets };
  for (const [name, entry] of Object.entries(box.secrets)) {
    if (master.secrets[name]?.value !== entry.value && !(name in secrets)) secrets[name] = entry;
  }
  const grants = { ...share.grants[slug] };
  for (const [name, access] of Object.entries(box.grants[slug] ?? {})) {
    if (name === drop || master.grants[slug]?.[name] !== undefined || name in grants) continue;
    grants[name] = access;
    const entry = box.secrets[name];
    if (entry !== undefined && !(name in secrets)) secrets[name] = entry;
  }
  return {
    secrets,
    grants: Object.keys(grants).length > 0 ? { [slug]: grants } : {},
    cloudflarePublishConnections: { ...onlyInBox(box.cloudflarePublishConnections, master.cloudflarePublishConnections), ...share.cloudflarePublishConnections },
    cloudflarePublishBindings: { ...onlyInBox(box.cloudflarePublishBindings, master.cloudflarePublishBindings), ...share.cloudflarePublishBindings },
    cloudflarePublishBoxHosts: { ...onlyInBox(box.cloudflarePublishBoxHosts, master.cloudflarePublishBoxHosts), ...share.cloudflarePublishBoxHosts },
  };
}

/**
 * Run `fn` with the store functions pointed at `storePath`. They read
 * `BBX_SECRETS_FILE` from `process.env` on each call, so the swap goes there;
 * only the one-operation `bbx engine secrets` process calls this.
 */
async function withStoreAt<T>(storePath: string, fn: () => Promise<T>): Promise<T> {
  const previous = process.env.BBX_SECRETS_FILE;
  process.env.BBX_SECRETS_FILE = storePath;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.BBX_SECRETS_FILE;
    else process.env.BBX_SECRETS_FILE = previous;
  }
}

/** Inside `asAccount`: read the master, which the box's account cannot, then go back to that account. */
async function readMaster(masterPath: string): Promise<SecretStoreData> {
  const account = process.geteuid?.();
  const switched = process.getuid?.() === 0 && account !== undefined && account !== 0;
  if (switched) process.seteuid?.(0);
  try {
    const loaded = await withStoreAt(masterPath, loadSecretStore);
    if (!loaded.ok) throw new SecretStoreAccessError({ storePath: masterPath, detail: loaded.error, refusingWrite: false });
    return loaded.value;
  } finally {
    if (switched) process.seteuid?.(account);
  }
}

/**
 * Rewrite the box's copy from the master store this process reads. The master
 * is read under the copy's lock, so of two overlapping refreshes the later
 * writer has the later master. Answers whether the copy held a grant for
 * `drop` before.
 */
export async function refreshBoxCopy(opts: { slug: string; box: UnitBox; drop?: string | undefined }): Promise<{ dropped: boolean }> {
  const masterPath = secretsFilePath();
  const dir = path.join(opts.box.home, ".config", "beebox");
  return withStoreAt(path.join(dir, "secrets.json"), () => asAccount(opts.box, async () => {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    return mutateSecretStore({ purpose: "refresh-box-copy" }, async (store) => {
      const master = await readMaster(masterPath);
      const dropped = opts.drop !== undefined && store.grants[opts.slug]?.[opts.drop] !== undefined;
      Object.assign(store, mergedCopy({ master, box: store, slug: opts.slug, drop: opts.drop }));
      return { dropped };
    });
  }));
}
