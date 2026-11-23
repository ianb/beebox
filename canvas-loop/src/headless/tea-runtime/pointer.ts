// Where the scripted pointer is, and the mouse message an events entry folds
// as: aimed by name or at its point (or the last point), hit-tested against the
// last drawn scene, with its modifier keys, pointer type, button and click
// count filled in (core/clicks.ts), as the browser runtime fills them.
import { NO_CLICKS, pointerDetails } from "../../core/clicks.js";
import type { ClickState } from "../../core/clicks.js";
import type { InteractionMsg } from "../../core/engagement.js";
import { hitTest } from "../../scene/hit/walk.js";
import type { Scene } from "../../scene/nodes.js";
import type { TeaScriptEvent } from "../tea-events.js";
import { aimAt } from "./aim.js";

type MouseEntry = Extract<TeaScriptEvent, { type: "mousedown" | "mouseup" | "mousemove" }>;

export class ScriptedPointer {
  #x = 0;
  #y = 0;
  #clicks: ClickState = NO_CLICKS;

  /** The message for `event` over `scene`, frame N−1's (undefined at frame 0). */
  msg(event: MouseEntry, scene: Scene | undefined): InteractionMsg {
    let hit: { target: string | undefined; targets: readonly string[] };
    if (event.target === undefined) {
      if (event.x !== undefined) this.#x = event.x;
      if (event.y !== undefined) this.#y = event.y;
      hit = scene === undefined ? { target: undefined, targets: [] } : hitTest(scene, [this.#x, this.#y]);
    } else {
      const aimed = aimAt(scene, { frame: event.frame, type: event.type, target: event.target });
      [this.#x, this.#y] = aimed.point;
      hit = aimed.hit;
    }
    const { details, state } = pointerDetails(this.#clicks, { ...event, x: this.#x, y: this.#y });
    this.#clicks = state;
    return { type: event.type, x: this.#x, y: this.#y, ...hit, ...details };
  }
}
