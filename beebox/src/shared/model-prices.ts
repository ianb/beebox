/**
 * List prices for the models a box can name, in US dollars per million tokens.
 * Source: https://platform.claude.com/docs/en/about-claude/pricing, read
 * 2026-12-25. Update a row when its price or `MODEL_ID` changes.
 *
 * A result is an estimate at pay-as-you-go prices. A box on a flat plan is not
 * billed this amount. A model with no row prices as `null`, never as 0.
 */

import { MODEL_ID } from "./model-ids.js";

/** Tokens of ONE model call. Prices can depend on the call's prompt size, so calls are priced one by one and then added. */
export interface CallTokens {
  /** Prompt tokens neither written to nor read from the cache. */
  input: number;
  output: number;
  /** Written to the five-minute cache. */
  cacheWrite5m: number;
  /** Written to the one-hour cache. */
  cacheWrite1h: number;
  cacheRead: number;
}

interface ModelPrice {
  input: number;
  output: number;
  /** Cache read price as a share of the input price. */
  cacheReadShare: number;
  /** Prompts over this many tokens, cached ones included, pay `factor` times every price. */
  longPrompt?: { over: number; factor: number };
}

const CACHE_WRITE_5M_SHARE = 1.25;
const CACHE_WRITE_1H_SHARE = 2;

const OPUS_5_5: ModelPrice = { input: 4, output: 20, cacheReadShare: 0.05 };
const SONNET_5_5: ModelPrice = { input: 2, output: 10, cacheReadShare: 0.05 };

const PRICES: ReadonlyMap<string, ModelPrice> = new Map([
  [MODEL_ID.fable, { input: 8, output: 40, cacheReadShare: 0.025 }],
  ["claude-fable-5-1", { input: 10, output: 50, cacheReadShare: 0.025 }],
  [MODEL_ID.opus, OPUS_5_5],
  ["claude-opus-5-5", OPUS_5_5],
  [MODEL_ID.sonnet, SONNET_5_5],
  ["claude-sonnet-5-5", SONNET_5_5],
  [MODEL_ID.haiku, { input: 0.1, output: 0.5, cacheReadShare: 0.1, longPrompt: { over: 100_000, factor: 5 } }],
]);

/** The list-price estimate for one model call in US dollars, or null for a model with no listed price here. */
export function priceCall(model: string, tokens: CallTokens): number | null {
  const price = PRICES.get(model);
  if (price === undefined) return null;
  const { input, output, cacheWrite5m, cacheWrite1h, cacheRead } = tokens;
  const prompt = input + cacheWrite5m + cacheWrite1h + cacheRead;
  const factor = price.longPrompt !== undefined && prompt > price.longPrompt.over ? price.longPrompt.factor : 1;
  const inputEquivalent = input + cacheWrite5m * CACHE_WRITE_5M_SHARE + cacheWrite1h * CACHE_WRITE_1H_SHARE + cacheRead * price.cacheReadShare;
  return (factor * (inputEquivalent * price.input + output * price.output)) / 1_000_000;
}
