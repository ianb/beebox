/**
 * Tells the box's server about errors its own views hit in this page, so the
 * agent can read them with `bbx view errors` (plan:view-failures-visible).
 *
 * A render error comes from the view's error boundary, a failed import from its
 * loader. An error in an event handler, a timer or a promise reaches only the
 * window, so it counts as a view's when its stack has a frame in that view's
 * module.
 */

import { errorMessage } from "@shared/error-guards";
import { trpcClient } from "./trpc/client";

type ViewErrorKind = "render" | "uncaught" | "rejection" | "load";

export interface ViewErrorInput {
  slug: string;
  /** The `?v=` the view's module was loaded with. */
  version: string;
  kind: ViewErrorKind;
  message: string;
  stack: string;
}

/** Mirror the caps of `views.reportError` (`webapp/trpc/routers/views.ts`): it refuses a longer value. */
const MAX_MESSAGE = 4000;
const MAX_STACK = 20_000;
/** A view that throws on every frame must not send a request for each. */
const MAX_REPORTS_PER_LOAD = 20;

/** The view, and the load of it, whose code is innermost in a stack. */
export function viewInStack(stack: string): { slug: string; version: string } | null {
  const match = /\/views\/([^\s/]+)\/module\.js\?v=(\d+):\d+:\d+/.exec(stack);
  const [, slug, version] = match ?? [];
  return slug === undefined || version === undefined ? null : { slug: decodeURIComponent(slug), version };
}

/** The reporting rules, apart from the window and the network. */
export function createViewErrorReporter(submit: (report: ViewErrorInput) => void): {
  report: (error: unknown, view: { slug: string; version: string; kind: ViewErrorKind; componentStack?: string }) => void;
  reportFromWindow: (error: unknown, kind: "uncaught" | "rejection") => void;
} {
  // React's development build raises a render error on the window as well.
  const seen = new WeakSet<object>();
  const sent = new Map<string, number>();

  function report(error: unknown, view: { slug: string; version: string; kind: ViewErrorKind; componentStack?: string }): void {
    if (typeof error === "object" && error !== null) {
      if (seen.has(error)) return;
      seen.add(error);
    }
    const load = `${view.slug} ${view.version}`;
    const count = sent.get(load) ?? 0;
    if (count >= MAX_REPORTS_PER_LOAD) return;
    sent.set(load, count + 1);
    const name = error instanceof Error ? `${error.name}: ` : "";
    const stack = error instanceof Error ? error.stack ?? "" : "";
    submit({
      slug: view.slug,
      version: view.version,
      kind: view.kind,
      message: `${name}${errorMessage(error)}`.slice(0, MAX_MESSAGE),
      stack: `${stack}\n${view.componentStack ?? ""}`.slice(0, MAX_STACK),
    });
  }

  return {
    report,
    reportFromWindow: (error, kind) => {
      const view = error instanceof Error ? viewInStack(error.stack ?? "") : null;
      if (view !== null) report(error, { ...view, kind });
    },
  };
}

const reporter = createViewErrorReporter((report) => {
  trpcClient.views.reportError.mutate(report).catch((error: unknown) => {
    // The error itself is already in the console and the client debug log.
    console.warn("view-error-report: could not send a view error", error);
  });
});

export const reportViewError = reporter.report;

let listening = false;

/** Start reporting errors that reach the window. Safe to call for every view. */
export function listenForViewErrors(): void {
  if (listening) return;
  listening = true;
  window.addEventListener("error", (event) => { reporter.reportFromWindow(event.error, "uncaught"); });
  window.addEventListener("unhandledrejection", (event) => { reporter.reportFromWindow(event.reason, "rejection"); });
}
