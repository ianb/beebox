import { pointerDetails } from "../../core/clicks.js";
import type { PointerDetails } from "../../core/clicks.js";
import { pointerMsg } from "../../core/input-msgs.js";
import type { MouseLine } from "../../core/input-msgs.js";
import type { HitScenes } from "./hit-scene.js";

/** Resolve a live pointer against the last committed hit scene. */
export class LivePointer {

  message(intent: PointerDetails & { type: MouseLine; x?: number; y?: number; cancelled?: true }, hits: HitScenes) {
    const x = intent.x ?? 0;
    const y = intent.y ?? 0;
    const { target, targets } = hits.at([x, y]);
    const details = pointerDetails(intent);
    return pointerMsg(intent.type, { at: { x, y, target, targets, ...details }, cancelled: intent.cancelled === true });
  }
}
