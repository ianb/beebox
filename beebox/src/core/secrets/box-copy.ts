/**
 * A unit host box's own copy of the secret store, refreshed from the host
 * (`bbx engine secrets grant`, `revoke`, `set`, `rm` and `copy-grants` run as root). The box's store is
 * `0600` under its own home, so only root can reach it; root writes it *as the
 * box user*, so a link planted in that home reaches nothing the box could not.
 * `deploy/add-box.sh` installs the first copy, with the same keep rule.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../shared/error-guards.js";
import { onUnitHost } from "../../lib/unit-host.js";
import { boxShareOf } from "./export-box.js";
import { loadSecretStore, mutateSecretStore, secretsFilePath, type SecretEntry, type SecretStoreData } from "./store.js";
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

/** Whether this is a unit host seen from outside any box's own unit. */
export async function isUnitHost(layout: UnitHostLayout): Promise<boolean> {
  if (onUnitHost()) return false;
  try {
    return (await fs.stat(layout.boxesRoot)).isDirectory();
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return false;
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

/** Which names a refresh was asked for; every other name keeps the value saved last and the access the box has. */
export interface CopyChange {
  /** Set or granted on the master just now: the master's value replaces the box's own. */
  take?: readonly string[] | undefined;
  /** Granted just now: the master's access level replaces the one the box has. */
  regrant?: readonly string[] | undefined;
  /** Revoked or removed: the box loses the grant. */
  drop?: string | undefined;
  /** The entry `drop` has on the master, when it is being removed there: the box's copy of it goes too. */
  removed?: SecretEntry | undefined;
}

/** Whether the box saved `own` itself after the master's `entry` was stored. */
function savedLater(own: SecretEntry, entry: SecretEntry): boolean {
  return own.value !== undefined && own.value !== entry.value && Date.parse(own.updated) > Date.parse(entry.updated);
}

/** The master as it will be once the entry being removed is gone. */
function withoutRemoved(master: SecretStoreData, change: CopyChange): SecretStoreData {
  if (change.removed === undefined) return master;
  return { ...master, secrets: Object.fromEntries(Object.entries(master.secrets).filter(([name]) => name !== change.drop)) };
}

/**
 * The master's share for `slug`, plus what the box saved on its own Admin page:
 * values, grants and publish records the master does not hold, and a value the
 * box saved over a granted one later than the master's. An access level the box
 * lowered or raised stays, and a grant it withdrew stays withdrawn. A value of the box's own stays also when its grant
 * is revoked: this may be its only copy.
 */
function mergedCopy(opts: { master: SecretStoreData; box: SecretStoreData; slug: string; change: CopyChange }): SecretStoreData {
  const { box, slug, change } = opts;
  const master = withoutRemoved(opts.master, change);
  const share = boxShareOf(master, slug);
  const secrets = { ...share.secrets };
  for (const [name, entry] of Object.entries(box.secrets)) {
    const held = secrets[name];
    if (held !== undefined) {
      if (change.take?.includes(name) !== true && savedLater(entry, held)) secrets[name] = entry;
      continue;
    }
    if (name === change.drop && change.removed !== undefined && !savedLater(entry, change.removed)) continue;
    if (master.secrets[name]?.value !== entry.value) secrets[name] = entry;
  }
  // A key the copy holds with no grant for it: the box withdrew the grant itself.
  const withdrew = (name: string): boolean =>
    box.secrets[name] !== undefined && box.grants[slug]?.[name] === undefined && change.regrant?.includes(name) !== true;
  const grants = Object.fromEntries(Object.entries(share.grants[slug] ?? {}).filter(([name]) => !withdrew(name)));
  for (const [name, access] of Object.entries(box.grants[slug] ?? {})) {
    if (name in grants && change.regrant?.includes(name) !== true) grants[name] = access;
    if (name === change.drop || master.grants[slug]?.[name] !== undefined || name in grants) continue;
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
 * `change.drop` before.
 */
export async function refreshBoxCopy(opts: { slug: string; box: UnitBox; change: CopyChange }): Promise<{ dropped: boolean }> {
  const masterPath = secretsFilePath();
  const { drop } = opts.change;
  const dir = path.join(opts.box.home, ".config", "beebox");
  return withStoreAt(path.join(dir, "secrets.json"), () => asAccount(opts.box, async () => {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    return mutateSecretStore({ purpose: "refresh-box-copy" }, async (store) => {
      const master = await readMaster(masterPath);
      const dropped = drop !== undefined && store.grants[opts.slug]?.[drop] !== undefined;
      Object.assign(store, mergedCopy({ master, box: store, slug: opts.slug, change: opts.change }));
      return { dropped };
    });
  }));
}
