/**
 * What a file view shows while it has nothing to show yet. Most loads finish
 * within a few frames, and text that comes and goes that fast reads as a
 * flash, so the label appears only once the load is slow. The busy region is
 * there from the start: `bbx browser screenshot` waits on it.
 *
 * While the box restarts, a load waits for it and then goes by itself
 * (`lib/trpc/box-recovery.ts`), so the view says that in place of the label.
 */

import { useEffect, useState } from "react";
import { useBoxNotAnswering } from "../../lib/trpc/box-recovery";
import { StatusMessage } from "../ui/StatusMessage";

const SHOW_AFTER_MS = 300;

export function PendingFileView({ label }: { label: string }) {
  const [slow, setSlow] = useState(false);
  const boxNotAnswering = useBoxNotAnswering();
  useEffect(() => {
    const timer = setTimeout(() => { setSlow(true); }, SHOW_AFTER_MS);
    return () => { clearTimeout(timer); };
  }, []);
  return <StatusMessage variant="inline" busy className={slow ? "p-4" : "p-4 invisible"}>
    {boxNotAnswering ? "The box is not answering. It may be restarting. This opens when the box is back." : label}
  </StatusMessage>;
}
