// What one `draw` produces (draft section 8): the scene and the kept outputs
// beside it, with the events and testing-mode warnings.
import type { CursorKind } from "../../core/tea.js";
import type { Scene, SceneNode } from "../nodes.js";
import type { CallSite } from "../call-site.js";
import type { ControlPlacement } from "./controls.js";
import type { DebugBox } from "./debug.js";
import type { HtmlPlaced } from "../html/nodes.js";
import type { UnderPlacement } from "../stills/under-shape.js";

/** The outputs of one `draw` that are not drawing (section 8), as the recorder collects them. */
export interface FrameOutputs {
  logs: string[];
  snapshots: (string | undefined)[];
  cursor: CursorKind | undefined;
  controls: ControlPlacement[];
  /** New picture versions recorded this frame: key and milliseconds (testing-mode re-records excluded). */
  pictures: { key: string; ms: number }[];
}

/** Everything one `draw` produced (draft section 8), and testing-mode warnings. */
export interface FrameRecord {
  readonly scene: Scene;
  readonly logs: readonly string[];
  /** One entry per `snapshot` call, with its label. */
  readonly snapshots: readonly (string | undefined)[];
  readonly debugBoxes: readonly DebugBox[];
  readonly cursor: CursorKind | undefined;
  /** `v.control` calls in call order (section 8): DOM inputs in the browser. */
  readonly controls: readonly ControlPlacement[];
  /** `popup` and `buttons` nodes the drawing returned, in draw order, each with its anchor in canvas pixels (html.ts). */
  readonly html: readonly HtmlPlaced[];
  /** Headless stand-ins for `controls`, in canvas coordinates, to draw above the scene (decision 9). */
  readonly standIns: readonly SceneNode[];
  readonly warnings: readonly string[];
  /** Testing mode: where the sketch made each drawing of the scene (the scene outline's `@file:line`); absent otherwise. */
  readonly sites?: WeakMap<SceneNode, CallSite> | undefined;
  /** Testing-mode performance hints (draft section 10): costs, not mistakes. */
  readonly hints: readonly string[];
  /** New picture versions recorded this frame, with the milliseconds each took. */
  readonly pictures: readonly { key: string; ms: number }[];
  /** The frame's still placed `under: true`, when it has one: the still, its matrix to canvas coordinates, and the leading background's color (stills/under-shape.ts). */
  readonly under?: UnderPlacement;
}
