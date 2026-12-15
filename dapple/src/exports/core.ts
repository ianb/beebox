/**
 * Figure contract, drawing types and seeded randomness. Import TeaScriptInput from @ianb/dapple/headless.
 * @see docs/contract.md
 */
export * from "../core/tea.js";
export { isPathShape } from "../core/paint.js";
export { SeededRandom } from "../core/prng.js";
export { DEFAULT_TODAY, todayProblem } from "../core/today.js";
export { formatArgs, formatValue } from "../core/format.js";
export type { LogLevel, SketchHost } from "../core/types.js";
