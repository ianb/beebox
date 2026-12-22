/**
 * Which view embeds which. Each `FileView` provides its own path, so a renderer
 * inside it can ask what it is embedded in, however deep the nesting.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";

interface HostView { path: string; parent: HostView | null }

const HostViewContext = createContext<HostView | null>(null);

export function HostViewProvider({ path, children }: { path: string; children: ReactNode }) {
  const parent = useContext(HostViewContext);
  const view = useMemo(() => ({ path: path.startsWith("/") ? path : `/${path}`, parent }), [path, parent]);
  return <HostViewContext.Provider value={view}>{children}</HostViewContext.Provider>;
}

/** The path of the view that embeds the calling renderer's own view; null when no view does. */
export function useEmbeddingView(): string | null {
  return useContext(HostViewContext)?.parent?.path ?? null;
}
