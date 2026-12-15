import type { ClickMsg, Msg } from "../../core/tea.js";
import { gestureMsg, keyMsg } from "../../core/input-msgs.js";
import { InputGate } from "../../headless/input-gate.js";
import type { TeaScriptInput } from "../../headless/tea-inputs.js";
import type { EmittedEvent } from "./engine-types.js";
import { type HitScenes, carryTargets, withHit } from "./hit-scene.js";
import { LivePointer } from "./live-pointer.js";

// A queued input before it is stamped with the tick it dispatches on. `snapshot`
// is a scripted-only directive (a forced capture, never live UI input), so it is
// excluded from the browser's intent stream and its recorded input log, and so
// is a mouse entry's `target` (scripted aim): the log keeps x and y only.
type InputIntent<T> = T extends unknown ? Omit<T, "tick" | "target"> : never;
export type Intent = InputIntent<Exclude<TeaScriptInput, { type: "snapshot" | "clock" }>>;

type Contract = ConstructorParameters<typeof InputGate>[0];
interface Dispatch {
  hits: HitScenes;
  handled: string[];
  fold(msg: Msg | ClickMsg): boolean;
  setParam(intent: Extract<Intent, { type: "param" }>): void;
}

/** Translate a browser action and report its engagement after the fold. */
export class LiveInputs {
  gate: InputGate;
  readonly #contract: Contract;
  readonly #deps: Dispatch;
  #pointer = new LivePointer();

  constructor(contract: Contract, deps: Dispatch) {
    this.#contract = contract;
    this.#deps = deps;
    this.gate = new InputGate(contract);
  }

  restart(): void {
    this.gate = new InputGate(this.#contract);
    this.#pointer = new LivePointer();
  }

  // Fold one queued intent and return the entry to stream. A `param` keeps its
  // clean shape (definitionally applied, no verdict); every interaction carries
  // the engagement verdict (accumulated `handled` names + model-reference change).
  dispatch(entry: TeaScriptInput, intent: Intent): EmittedEvent {
    this.#deps.handled.length = 0;
    const msg = this.gate.message(this.#toMsg(intent));
    if (!msg) return entry;
    const changed = this.#deps.fold(msg);
    if (msg.type === "param") return entry;
    const emitted = { ...entry, handled: [...this.#deps.handled], changed };
    return "targets" in msg ? carryTargets(emitted, msg) : emitted;
  }

  #toMsg(intent: Intent): Msg {
    switch (intent.type) {
      case "mousedown":
      case "mouseup":
      case "mousemove": return this.#pointer.message(intent, this.#deps.hits);
      case "wheel":
      case "pinch":
        // A gesture is at its own point; it does not move the pointer.
        return withHit(gestureMsg(intent, { x: intent.x ?? 0, y: intent.y ?? 0, target: undefined, targets: [] }), this.#deps.hits.lazyAt([intent.x ?? 0, intent.y ?? 0]));
      case "mouseleave":
        return { type: "pointer", phase: "leave" };
      case "keydown":
      case "keyup":
        return keyMsg(intent.type, intent.key ?? "");
      case "param":
        this.#deps.setParam(intent);
        return { type: "param", name: intent.name, value: intent.value };
      case "button":
        return { type: "button", name: intent.name };
      case "html":
        return intent;
    }
  }
}
