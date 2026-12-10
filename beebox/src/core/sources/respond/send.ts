/**
 * The real notice sender: a quiet notification that opens the source card.
 * The caller supplies how it is delivered: a scheduled run holds no push
 * keys, so the CLI passes the sender that asks the box server. See
 * plan:web-data-sources (Track E).
 */

import { parseTarget } from "../../notification/target.js";
import { notificationReached, type NotifySender } from "../../notify-boxholder.js";
import type { SendNotice } from "./deliver.js";

export function boxNoticeSender(sourceName: string, sender: NotifySender): SendNotice {
  return async ({ title, body, tag, cardRel }) => {
    const result = await sender.send({
      intent: { title, body, tag, target: parseTarget(`card:${cardRel}`), loudness: "quiet", source: `source:${sourceName}` },
    });
    return notificationReached(result);
  };
}
