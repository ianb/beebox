// A mount that starts at a manifest moment: the recipe (by name from the
// manifest, or given) and the content of its inputs file, as the options the
// runtime starts with. The plan is the one the headless runner replays
// (headless/moment-plan.ts), so both reach the same state.
import { checkedReading } from "../core/wall-clock.js";
import { CliError } from "../headless/errors.js";
import { checkMoment, momentPlan, type MomentRecipe } from "../headless/moment-plan.js";
import { validateRun } from "../headless/tea-runtime/validate-run.js";
import type { LoadedTeaModule } from "../headless/tea-load.js";
import type { ClockOptions } from "./runtime/live-clock.js";
import type { ParamOverrides, StartScript } from "./runtime/engine-types.js";

export type { MomentRecipe };
export type { FigureRecording } from "./runtime/engine-types.js";

/** Where a mount starts instead of the figure's first image. */
export interface MomentOptions {
  /**
   * Start at a moment: its name in `manifest.moments`, or the recipe itself. The figure starts with the
   * recipe's params, seed and clock, replays its inputs without drawing, draws once at `at`, and waits
   * paused (pass `autoplay: true` to play on). The state is the one `dapple run --moment` reaches.
   */
  moment?: string | MomentRecipe;
  /** The parsed content of the recipe's `inputs` file (a browser cannot read it); needed when the recipe names one. */
  momentInputs?: unknown;
}

export interface MomentStart extends ClockOptions {
  seed: number;
  initialParams: ParamOverrides;
  reducedMotion: boolean;
  script: StartScript;
}

function recipeOf(moment: string | MomentRecipe, moments: Readonly<Record<string, MomentRecipe>> | undefined): { name: string; recipe: MomentRecipe } {
  if (typeof moment !== "string") {
    // A recipe given directly has not been through the manifest's check.
    checkMoment(moment, "moment");
    return { name: "moment", recipe: moment };
  }
  const recipe = moments !== undefined && Object.hasOwn(moments, moment) ? moments[moment] : undefined;
  if (recipe === undefined) throw new CliError({ detail: `unknown moment ${JSON.stringify(moment)}: pass the manifest that names it, or the recipe` });
  return { name: moment, recipe };
}

/** The start a moment names, or undefined without one. Throws what the headless run would: an unknown name, inputs the figure does not accept. */
export function momentStart(module: LoadedTeaModule, opts: MomentOptions & { manifest?: { moments?: Readonly<Record<string, MomentRecipe>> } }): MomentStart | undefined {
  if (opts.moment === undefined) return undefined;
  const { name, recipe } = recipeOf(opts.moment, opts.manifest?.moments);
  if (recipe.inputs !== undefined && opts.momentInputs === undefined) throw new CliError({ detail: `moment ${JSON.stringify(name)} names the inputs file ${recipe.inputs}: pass its parsed content as momentInputs` });
  const plan = momentPlan({ module, moment: recipe, name, inputs: opts.momentInputs });
  validateRun({ ...plan, module, tickRate: 60 });
  // A recorded clock start keeps its civil reading, so another time zone database gives the same date.
  const clock: ClockOptions = "today" in plan ? { today: plan.today } : { clock: plan.clock.instant, zone: plan.clock.zone, ...("reading" in plan.clock ? { reading: checkedReading(plan.clock.reading) } : {}) };
  return { ...clock, seed: plan.seed, initialParams: plan.initialParams, reducedMotion: plan.reducedMotion, script: { inputs: plan.inputs, ...(plan.ticks === undefined ? {} : { ticks: plan.ticks }) } };
}

/** `opts` as the mount runs it: at its moment, the recipe's own seed, params, clock and motion replace the mount's. */
export function atMoment<O extends MomentOptions & ClockOptions & { manifest?: { moments?: Readonly<Record<string, MomentRecipe>> } }>(module: LoadedTeaModule, opts: O): O {
  const start = momentStart(module, opts);
  return start === undefined ? opts : { ...opts, today: undefined, clock: undefined, zone: undefined, reading: undefined, ...start };
}
