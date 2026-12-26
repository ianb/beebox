/**
 * What an OpenRouter arm needs and no other arm may have: a key in the run's own
 * secret store, and a stop on spending. OpenRouter bills each call, so these arms
 * cost real money. The stop reads the key's own usage figure, because a price
 * worked out from a transcript can be wrong.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { errnoCode } from "../../../shared/error-guards.js";
import { OPENROUTER_KEY_ENV, openRouterDevKey } from "../../lib/openrouter-dev-key.js";
import { BENCH_BOX_NAME } from "../work-dir.js";
import { BenchUsageError, RECORDED_DATA } from "./plan.js";

/** Dollars the boxholder allows in all (2026-12-25). */
const CAP_USD = 20;
/** The figure comes a minute or more late, and runs already started go on. */
const MARGIN_USD = 2;
/** Left in the account for whatever else uses it; the boxes may share it. */
const KEEP_USD = 5;
/** Where the key's usage stood before the first of these runs. Kept across invocations. */
const LEDGER = join(RECORDED_DATA, "openrouter-budget.json");

const ledgerSchema = z.object({ usageAtStart: z.number() });
const keySchema = z.object({ data: z.object({ usage: z.number() }) });
const creditsSchema = z.object({ data: z.object({ total_credits: z.number(), total_usage: z.number() }) });

class NoOpenRouterKeyError extends BenchUsageError {
  constructor() {
    super(`an OpenRouter arm needs ${OPENROUTER_KEY_ENV} in beebox/.env`);
    this.name = "NoOpenRouterKeyError";
  }
}

class OpenRouterUsageError extends Error {
  constructor(status: number) {
    super(`OpenRouter did not say what was spent or what is left (HTTP ${String(status)}), so no run starts`);
    this.name = "OpenRouterUsageError";
  }
}

class BudgetSpentError extends Error {
  constructor(spent: number) {
    super(`OpenRouter runs have cost $${spent.toFixed(2)} of the $${String(CAP_USD)} allowed; no more will start`);
    this.name = "BudgetSpentError";
  }
}

class LowBalanceError extends Error {
  constructor(left: number) {
    super(`the OpenRouter account has $${left.toFixed(2)} left; no run starts below $${String(KEEP_USD)}, because the boxes may use the same account`);
    this.name = "LowBalanceError";
  }
}

export function assertBalanceLeft({ credits, usage }: { credits: number; usage: number }): void {
  const left = credits - usage;
  if (left < KEEP_USD) throw new LowBalanceError(left);
}

export function assertWithinBudget({ usage, usageAtStart }: { usage: number; usageAtStart: number }): void {
  const spent = usage - usageAtStart;
  if (spent >= CAP_USD - MARGIN_USD) throw new BudgetSpentError(spent);
}

async function openRouterFigures(key: string, name: "key" | "credits"): Promise<unknown> {
  const response = await fetch(`https://openrouter.ai/api/v1/${name}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!response.ok) throw new OpenRouterUsageError(response.status);
  return response.json();
}

async function startingUsage(current: number): Promise<number> {
  try {
    return ledgerSchema.parse(JSON.parse(await readFile(LEDGER, "utf8"))).usageAtStart;
  } catch (error) {
    if (errnoCode(error) !== "ENOENT") throw error;
  }
  await mkdir(dirname(LEDGER), { recursive: true });
  await writeFile(LEDGER, `${JSON.stringify({ usageAtStart: current })}\n`);
  return current;
}

/** Throws when the allowance or the account's credit is used up; else puts the key where only this run's box finds it. */
export async function giveOpenRouterKey(secretsFile: string): Promise<void> {
  const key = await openRouterDevKey();
  if (key === null) throw new NoOpenRouterKeyError();
  const [ofKey, ofAccount] = await Promise.all([openRouterFigures(key, "key"), openRouterFigures(key, "credits")]);
  const account = creditsSchema.parse(ofAccount).data;
  assertBalanceLeft({ credits: account.total_credits, usage: account.total_usage });
  const { usage } = keySchema.parse(ofKey).data;
  assertWithinBudget({ usage, usageAtStart: await startingUsage(usage) });
  const store = { secrets: { openrouter: { value: key, updated: new Date().toISOString() } }, grants: { [BENCH_BOX_NAME]: { openrouter: "server" } } };
  await writeFile(secretsFile, JSON.stringify(store), { mode: 0o600 });
}
