/**
 * The machine-level secret store: one 0600 JSON file per machine, outside every
 * box tree (`plan:secret-custody`, Track 2).
 *
 * Shape: `secrets` maps a flat name to one entry (the single copy of a value,
 * plus its metadata); `grants` maps a BOX SLUG to the names that box may
 * resolve, each carrying its access level. Adding a secret and granting it are
 * separate acts — adding makes a name *grantable* machine-wide, granting is the
 * per-box opt-in. Nothing here reads a box tree.
 *
 * File discipline follows the codebase's other credential stores
 * (`webapp/local-users.ts`, `connectors/google-token-store.ts`): every mutation
 * runs under a cross-process `file-lock.ts` guard and lands through
 * `writeFileAtomic` with `mode: 0o600`. Reads are lock-free — a stale-by-one
 * read is harmless, and the resolver's hot path must not take a lock.
 *
 * Fail-closed on load: a missing file is an EMPTY store (the first-run case,
 * not an error), but a file that exists and does not parse or does not validate
 * is the `store-unreadable` condition — the whole machine reads as "no grants"
 * rather than the store silently degrading to a partial parse.
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../../lib/atomic-write.js";
import { errnoCode, errorMessage } from "../../shared/error-guards.js";
import { withFileLock } from "../../lib/file-lock.js";
import { err, ok, type Result } from "../../shared/result.js";
import { RealSecretStoreInTestError, SecretStoreAccessError } from "./errors.js";

/** How long a mutation waits for a contending writer before giving up. */
const LOCK_WAIT_MS = 10_000;

/** `agent` includes server access; `server` is the strict default. */
export const secretAccessLevelSchema = z.enum(["server", "agent"]);
export type SecretAccessLevel = z.infer<typeof secretAccessLevelSchema>;

const verifiedSchema = z.object({
  status: z.enum(["ok", "failed", "unchecked"]),
  at: z.string(),
  reason: z.string().optional(),
});

const secretEntrySchema = z.object({
  /** Absent for a DECLARED slot whose value has not been supplied yet. */
  value: z.string().optional(),
  note: z.string().optional(),
  updated: z.string(),
  /* A `uses` list of declared reasons lived here until 2026-12-18
   * (`plan:secrets-add-grant`, Track D). The schema strips it from an old
   * store on the next write; `note` is the one free-text description. */
  /** Distinct `purpose` labels seen on real resolves — what this secret is
   *  ACTUALLY used for, as opposed to what anyone said. Recorded on the same
   *  best-effort path as `lastUsed`; the access log holds the full history. */
  purposes: z.array(z.string()).optional(),
  /** Probe result. The probe machinery itself is a later chunk; the field is
   *  read here (a `failed` status makes a successful resolve `suspect`). */
  verified: verifiedSchema.optional(),
  formatHint: z.string().optional(),
  /** Box slug → last resolve time, summarized from the access log (hourly). */
  lastUsed: z.record(z.string(), z.string()).optional(),
  /** The slug of the box whose agent DECLARED this slot, when one did.
   *  Attribution only — it confers no access (a declared slot is ungranted
   *  until the boxholder grants it), but without it `bbx secrets status <box>`
   *  cannot show a box the slots it asked for and is still waiting on. */
  declaredBy: z.string().optional(),
  /** The access level `declaredBy`'s agent said it needs. Attribution only,
   *  like `declaredBy`, and written only together with it: it grants nothing,
   *  never changes a grant, and only sets where the admin page's grant
   *  control starts for that box. */
  declaredAccess: secretAccessLevelSchema.optional(),
  /** Set for structurally per-box secrets (a publish token scoped to
   *  one bucket), together with `shareable: false`. */
  owningBox: z.string().optional(),
  shareable: z.boolean().optional(),
});
export type SecretEntry = z.infer<typeof secretEntrySchema>;

/**
 * Cloudflare publishing credentials use their own broker slot rather than a
 * generic named secret. This prevents the generic secrets UI/CLI from raising
 * the grant to `agent` and exposing an account deployment token to box code.
 */
const cloudflarePublishGrantSchema = z.literal("server");
const cloudflarePublishConnectionSchema = z.object({
  accountId: z.string().regex(/^[\da-f]{32}$/i),
  credentialType: z.enum(["account-api-token", "user-api-token"]),
  /** Absent after local revocation; never returned from management APIs. */
  apiToken: z.string().min(1).optional(),
  tokenId: z.string().min(1).optional(),
  verifiedAt: z.string().datetime({ offset: true }).optional(),
  capabilities: z.object({
    tokenForAccountVerifiedAt: z.string().datetime({ offset: true }),
    r2ObjectWriteVerifiedAt: z.string().datetime({ offset: true }).optional(),
    workerDeployVerifiedAt: z.string().datetime({ offset: true }).optional(),
    accessLiveVerifiedAt: z.string().datetime({ offset: true }).optional(),
  }).optional(),
  revokedAt: z.string().datetime({ offset: true }).optional(),
  grants: z.record(z.string(), cloudflarePublishGrantSchema),
});
export type CloudflarePublishConnectionRecord = z.infer<typeof cloudflarePublishConnectionSchema>;

/** Server-owned routing locator only; audience and release authority stay in R2. */
const cloudflarePublishBindingSchema = z.object({
  boxSlug: z.string().min(1),
  connectionName: z.string().min(1),
  accountId: z.string().regex(/^[\da-f]{32}$/i),
  bucketName: z.string().min(1),
  workerName: z.string().min(1),
  hostHandle: z.string().min(1),
  /** Exact Worker Custom Domain assigned by Admin; absent for workers.dev-only sites. */
  customHostname: z.string().min(1).optional(),
  customHostnameStatus: z.enum(["pending", "attached"]).optional(),
  createdAt: z.string().datetime({ offset: true }),
});
export type CloudflarePublishBindingRecord = z.infer<typeof cloudflarePublishBindingSchema>;

/** One immutable shared publishing origin per box and Cloudflare connection. */
const cloudflarePublishBoxHostSchema = z.object({
  connectionName: z.string().min(1),
  accountId: z.string().regex(/^[\da-f]{32}$/i),
  bucketName: z.string().min(1),
  workerName: z.string().min(1),
  hostHandle: z.string().min(1),
  hostname: z.string().min(1),
  status: z.enum(["pending", "attached"]),
  createdAt: z.string().datetime({ offset: true }),
});
export type CloudflarePublishBoxHostRecord = z.infer<typeof cloudflarePublishBoxHostSchema>;

const secretStoreSchema = z.object({
  secrets: z.record(z.string(), secretEntrySchema),
  grants: z.record(z.string(), z.record(z.string(), secretAccessLevelSchema)),
  /** Optional for backwards compatibility with existing machine stores. */
  cloudflarePublishConnections: z.record(z.string(), cloudflarePublishConnectionSchema).optional(),
  /** Keyed globally by PubId so one box cannot claim another box's publication. */
  cloudflarePublishBindings: z.record(z.string(), cloudflarePublishBindingSchema).optional(),
  /** Optional for compatibility with machine stores written before shared hosts. */
  cloudflarePublishBoxHosts: z.record(z.string(), cloudflarePublishBoxHostSchema).optional(),
});
export type SecretStoreData = z.infer<typeof secretStoreSchema>;

/** The empty store — what a machine with no secrets file has. */
function emptySecretStore(): SecretStoreData {
  return { secrets: {}, grants: {}, cloudflarePublishConnections: {}, cloudflarePublishBindings: {} };
}

/**
 * Where the store lives. `BBX_SECRETS_FILE` overrides (tests and any operator
 * running a second machine profile); the default joins the existing
 * machine-level credential neighborhood rather than inventing a location class.
 */
export function secretsFilePath(): string {
  const override = process.env.BBX_SECRETS_FILE;
  if (override !== undefined && override !== "") return override;
  return defaultSecretsFilePath();
}

/**
 * The store's location when nothing overrides it: the boxholder's real keys.
 *
 * A test process must never reach that file. `.taprc` preloads point the store
 * and `HOME` somewhere disposable, but a test run any other way (`node` on a
 * `.test.ts` file, `tap` from a directory without `beebox/.taprc`) skipped
 * them, and on 2026-10-18 `adapters.test.ts` overwrote the boxholder's real
 * `replicate` key five times. So the fallback refuses when the process is a
 * test and `HOME` is still the account's real home directory.
 * `BBX_TEST_REAL_HOME=1` (the manual suite) opts out.
 */
function defaultSecretsFilePath(): string {
  const file = homeSecretsFilePath();
  if (isTestProcess() && process.env.BBX_TEST_REAL_HOME !== "1" && path.resolve(os.homedir()) === path.resolve(os.userInfo().homedir)) {
    throw new RealSecretStoreInTestError(file);
  }
  return file;
}

function homeSecretsFilePath(): string {
  return path.join(os.homedir(), ".config", "beebox", "secrets.json");
}

/** Whether this process is a test: under tap or `node --test`, or `node` run directly on a test file. */
function isTestProcess(): boolean {
  if (process.env.TAP === "1" || process.env.NODE_TEST_CONTEXT !== undefined) return true;
  const entry = process.argv[1] ?? "";
  return /\.test\.[cm]?[jt]sx?$/.test(entry);
}

/**
 * Whether this process reads a store that is NOT the machine's shared one.
 * The one thing this decides is whether agent browsing may act as the owner
 * on the Secrets panel (`server-box-scope.ts`) — a test box on its own store
 * can, a box on the real store cannot.
 *
 * `BBX_SECRETS_FILE` alone is not the signal: it is an override anyone may
 * set, and `main`'s box inherits the shell and `.env`, so an operator who
 * pointed it at the real file would otherwise have opened that file to the
 * browse identity. Isolation is asserted by whoever built the environment —
 * the dev router for a worktree box (`router-worktree-start.ts`), a test
 * for its tmp store — with `BBX_SECRETS_STORE_ISOLATED=1`, and even then only
 * counts when the override really is a different file from the default.
 */
export function secretsStoreIsIsolated(): boolean {
  if (process.env.BBX_SECRETS_STORE_ISOLATED !== "1") return false;
  const override = process.env.BBX_SECRETS_FILE;
  if (override === undefined || override === "") return false;
  return path.resolve(override) !== homeSecretsFilePath();
}

/** The access log's directory: a `secrets-log/` sibling of the store file. */
export function secretsLogDir(): string {
  const file = secretsFilePath();
  return path.join(path.dirname(file), `${path.basename(file, path.extname(file))}-log`);
}

function lockPath(): string {
  return `${secretsFilePath()}.lock`;
}

/**
 * Read the store. A missing file is `ok(emptyStore)`; anything else that
 * prevents a valid read — an IO error, malformed JSON, a hand-edit that fails
 * the schema — is a failure carrying a one-line detail for the refusal message.
 */
export async function loadSecretStore(): Promise<Result<SecretStoreData, string>> {
  const file = secretsFilePath();
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf-8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return ok(emptySecretStore());
    return err(errorMessage(e));
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    return err(`invalid JSON (${errorMessage(e)})`);
  }
  const parsed = secretStoreSchema.safeParse(json);
  if (!parsed.success) {
    return err(`does not match the store schema (${parsed.error.issues[0]?.message ?? "unknown issue"})`);
  }
  return ok(parsed.data);
}

/** Load, or throw the lifecycle error a mutating caller reports to its operator. */
async function loadForMutation(): Promise<SecretStoreData> {
  const loaded = await loadSecretStore();
  if (loaded.ok) return loaded.value;
  throw new SecretStoreAccessError({ storePath: secretsFilePath(), detail: loaded.error, refusingWrite: true });
}

/** Serialize and replace the store file, 0600, atomically. */
async function writeSecretStore(store: SecretStoreData): Promise<void> {
  const validated = secretStoreSchema.parse(store);
  await writeFileAtomic(secretsFilePath(), {
    content: `${JSON.stringify(validated, null, 2)}\n`,
    mode: 0o600,
  });
}

/**
 * Read-modify-write the store under the cross-process lock. `mutate` receives
 * the freshly-read store and mutates it in place; its return value is passed
 * back to the caller, and the mutated store is always written. A caller that
 * may not need to write at all (the hourly `lastUsed` stamp) decides that from
 * a lock-free `loadSecretStore` first, so the common path never takes the lock.
 */
export async function mutateSecretStore<T>(
  opts: { purpose: string },
  mutate: (store: SecretStoreData) => Promise<T> | T,
): Promise<T> {
  return withFileLock(
    { lockPath: lockPath(), metadata: { purpose: `secrets-${opts.purpose}` }, waitMs: LOCK_WAIT_MS },
    async () => {
      const store = await loadForMutation();
      const result = await mutate(store);
      await writeSecretStore(store);
      return result;
    },
  );
}
