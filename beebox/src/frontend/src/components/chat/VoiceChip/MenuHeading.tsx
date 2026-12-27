import type { ReactNode } from "react";

/** The heading of one group of rows in Voice settings. */
export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="px-3 py-1 text-xs font-medium uppercase tracking-wide text-warm-700">{children}</div>;
}
