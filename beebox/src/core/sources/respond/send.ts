/** The real notice sender: a quiet notification that opens the source card. See plan:web-data-sources (Track E). */

import { parseTarget } from "../../notification/target.js";
import { notificationReached, notifyBoxholder } from "../../notify-boxholder.js";
import type { SendNotice } from "./deliver.js";

export function boxNoticeSender(boxRoot: string, sourceName: string): SendNotice {
  return async ({ title, body, tag, cardRel }) => {
    const result = await notifyBoxholder(boxRoot, {
      intent: { title, body, tag, target: parseTarget(`card:${cardRel}`), loudness: "quiet", source: `source:${sourceName}` },
    });
    return notificationReached(result);
  };
}
