import type { HarnessContent } from "./chat-scroll-model";
import type { RunContext, Sampler } from "./chat-scroll-sampler";
import type { Step } from "./chat-scroll-steps";

/** The steps that model a card pane beside the chat, or over all of it. */
type WidthStep = Extract<Step, { k: "wrapWidth" | "resizeWidth" }>;
type PaneStep = WidthStep | Extract<Step, { k: "hide" | "show" }>;

export function isPaneStep(step: Step): step is PaneStep {
  return step.k === "wrapWidth" || step.k === "resizeWidth" || step.k === "hide" || step.k === "show";
}

function resizeHarnessWidth(step: WidthStep, apply: (fn: (prev: HarnessContent) => HarnessContent) => void): void {
  apply((prev) => ({
    ...prev,
    frameWidthPx: step.px,
    wrappingMessages: step.k === "wrapWidth" ? true : prev.wrappingMessages,
  }));
}

export async function runPaneStep(step: PaneStep, { ctx, sampler, settle }: { ctx: RunContext; sampler: Sampler; settle: () => Promise<void> }): Promise<void> {
  if (step.k === "hide" || step.k === "show") {
    const el = ctx.scroller();
    if (el) el.style.display = step.k === "hide" ? "none" : "";
    await settle();
    return;
  }
  const resize = async (): Promise<void> => {
    resizeHarnessWidth(step, ctx.apply);
    await settle();
  };
  // `wrapWidth` swaps the fixed blocks for wrapping text: setup, not a pane change.
  if (step.k === "wrapWidth") await sampler.duringSetup(resize);
  else await resize();
}
