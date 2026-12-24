// Reply in the session in a strip: what a raw index.html exhibit gets when it
// opts into the control bar (controls.ts). Kept apart from the mount so a test
// can render it without the mount's stylesheet import.

import type { ReactNode } from "react";

import { ReplyInSessionButton } from "../Container.js";

export function ControlBar({ scope }: { scope: string }): ReactNode {
  return (
    <div className="flex min-h-12 items-start border-t border-stone-300 bg-stone-50 px-4 py-1.5">
      <ReplyInSessionButton scope={scope} />
    </div>
  );
}
