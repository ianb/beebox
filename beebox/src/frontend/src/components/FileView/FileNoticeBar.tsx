import type { ReactNode } from "react";
import { MaterialContext } from "../ui/material";

/** The one-line bar above a file's body that says something about the file. It paints its own app surface, so it keeps app ink on a material desk. */
export function FileNoticeBar({ children }: { children: ReactNode }) {
  return (
    <MaterialContext.Provider value={false}>
      <div className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 border-b border-accent/30 bg-accent-50 print:hidden">
        {children}
      </div>
    </MaterialContext.Provider>
  );
}
