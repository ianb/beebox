/** bbx source tell <Name> <title>: tell the person how a source's failure ended (`core/sources/respond/tell.ts`). */

import { SourceNotFoundError } from "../../../core/sources/declare.js";
import type { SendNotice } from "../../../core/sources/respond/deliver.js";
import { boxNoticeSender } from "../../../core/sources/respond/send.js";
import { tellPerson } from "../../../core/sources/respond/tell.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { routedSender } from "../../lib/notify-route.js";

export interface SourceTellOptions {
  body: string;
  target?: string | undefined;
}

export interface SourceTellInput {
  name: string;
  title: string;
  options: SourceTellOptions;
  /** The notice sender; the box's notifications unless a test replaces it. */
  send?: SendNotice;
}

export async function runSourceTell(boxRoot: string, { name, title, options, send }: SourceTellInput): Promise<number> {
  try {
    const reached = await tellPerson(boxRoot, { name, title, body: options.body, target: options.target, now: getBoxTimeISO(boxRoot), send: send ?? boxNoticeSender(name, routedSender(boxRoot)) });
    if (!reached) console.error("Error: the notice reached no channel; nothing was marked as answered");
    return reached ? 0 : 1;
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
}
