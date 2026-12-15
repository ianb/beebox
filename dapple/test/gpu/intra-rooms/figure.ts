// Intra (intra-game), room by room, from the side: one shared kit (kit-tea.ts,
// props-tea.ts, sky-tea.ts), one file per room. Pick the room with the `room`
// param. Rooms wider than the view pan with their walker.
import type { AcceptsDecl, DeepReadonly, Drawing, Msg, ParamValues, ParamsDecl, RootDrawing, DrawTools } from "@ianb/dapple";
import { type RoomSpec, dim, exitGlows, paintShell } from "./kit-tea.js";
import { ROOMS, ROOM_IDS } from "./rooms-tea.js";
import { VIEW_H, VIEW_W, m } from "./sizes-tea.js";
import { paintSky } from "./sky-tea.js";

const params = {
  room: { type: "select", options: ROOM_IDS, default: ROOM_IDS[0], label: "Room" },
} as const satisfies ParamsDecl;

export const accepts = { time: "always", params } as const satisfies AcceptsDecl;

export const size = { width: VIEW_W, height: VIEW_H };

export interface Model {
  tick: number;
}
export function init(): Model {
  return { tick: 0 };
}
export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>): Model {
  switch (msg.type) {
    case "tick":
      return { tick: msg.tick };
  }
}

function roomOf(id: string): RoomSpec | undefined {
  return ROOMS.find((r) => r.id === id);
}

/** Where the view sits along a room wider than it: centered, or following `focus` (px). */
function cameraX(r: RoomSpec, focus: number): number {
  const w = m(r.width);
  if (w <= VIEW_W) return (VIEW_W - w) / 2;
  return -Math.max(0, Math.min(w - VIEW_W, focus - VIEW_W / 2));
}

/** The still room, kept as one symbol. Port (scene core chunk 5): the strip of
 * 1200 px sprites becomes one symbol as wide as the room plus its margins. A
 * symbol keeps what it draws outside its box (draft decision 3), so a strip of
 * chunks would each draw the whole room; nothing needs chunking once placement
 * replays. */
function paintCached(d: DrawTools, r: RoomSpec): Drawing {
  const x0 = -300, x1 = m(r.width) + 300;
  const pic = d.symbol({ key: `room-${r.id}`, width: x1 - x0, height: VIEW_H }, () => {
    return d.group({ translate: [-x0, 0] }, paintShell(d, r));
  });
  return d.use(pic, x0, 0);
}

export function draw(d: DrawTools, model: DeepReadonly<Model>, p: ParamValues<typeof params>): RootDrawing {
  const out: Drawing[] = [];
  const r = roomOf(p.room);
  if (!r) return out;
  const t = model.tick;
  out.push(d.background("#0c0a0e"));
  const focus = r.focus?.(t) ?? m(r.width) / 2;
  out.push(d.group({ translate: [cameraX(r, focus), 0] }, [
    paintCached(d, r),
    dim(d, r),
    paintSky(d, r, t),
    exitGlows(d, r, t),
    r.live?.(d, t),
  ]));
  out.push(d.rect(0, 0, VIEW_W, VIEW_H, { fill: d.radialGradient(VIEW_W / 2, VIEW_H * 0.5, VIEW_W * 0.68, VIEW_H * 0.7, [[0.65, "rgba(8,6,12,0)"], [1, "rgba(8,6,12,0.55)"]]) }));
  return out;
}
