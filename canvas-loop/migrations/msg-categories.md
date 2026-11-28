# Migrating a sketch to the grouped `Msg`

Read this when a sketch fails its type check with a line such as
`msg.type "mousedown" was removed: input messages are grouped now`.

canvas-loop's `Msg` now groups input by kind. Mouse and key messages became
`pointer` and `key` messages with a `phase`, and the union gained `wheel`
and `pinch`. Only `update` (and helpers that take a `Msg`) change. Events
files do not change: their lines keep `mousedown`, `keydown` and the other
old names.

## The mapping

| Old `msg.type` | New message |
| --- | --- |
| `"mousedown"` | `type: "pointer"`, `phase: "down"` |
| `"mouseup"` | `type: "pointer"`, `phase: "up"` |
| `"mousemove"` | `type: "pointer"`, `phase: "move"` |
| `"mouseleave"` | `type: "pointer"`, `phase: "leave"` (no `x`, `y` or targets) |
| `"keydown"` | `type: "key"`, `phase: "down"` |
| `"keyup"` | `type: "key"`, `phase: "up"` |
| (new) | `type: "wheel"`: `x`, `y`, `target`, `targets`, `dx`, `dy` |
| (new) | `type: "pinch"`: `x`, `y`, `target`, `targets`, `scale` |

Every field keeps its name and meaning: `x`, `y`, `target`, `targets`,
the modifier keys and `pointerType` on `down`, `up` and `move`; `button`
and `clicks` on `down` and `up`; `cancelled` on `up`; `key` on both key
phases. Type names: `PointerMsg`, `KeyMsg`, `WheelMsg`, `PinchMsg`.

## Before and after

Before:

```ts
switch (msg.type) {
  case "tick": return step(model);
  case "mousedown": return grab(model, msg.x, msg.y);
  case "mousemove": return drag(model, msg.x, msg.y);
  case "mouseup": return drop(model);
  case "keydown": return msg.key === "r" ? reset() : model;
  case "keyup":
  case "mouseleave":
  case "param":
  case "trigger":
    return model;
}
```

After: one arm per kind; a kind with several phases goes to a function
that switches on `phase` (a nested `switch` reads as a fallthrough to the
lint).

```ts
function onPointer(model: Model, msg: PointerMsg): Model {
  switch (msg.phase) {
    case "down": return grab(model, msg.x, msg.y);
    case "move": return drag(model, msg.x, msg.y);
    case "up": return drop(model);
    case "leave": return model;
  }
}

switch (msg.type) {
  case "tick": return step(model);
  case "pointer": return onPointer(model, msg);
  case "key": return msg.phase === "down" && msg.key === "r" ? reset() : model;
  case "wheel":
  case "pinch":
  case "param":
  case "trigger":
    return model;
}
```

A sketch that reacts to one phase only can test it in place:
`case "pointer": return msg.phase === "down" ? grab(model, msg.x, msg.y) : model;`

## Mechanical steps

1. Replace each `case "mousedown":` (and the other old names) by an arm for
   its kind. Where one old case returned for several pointer types, keep
   one `case "pointer":` and test `msg.phase`.
2. Replace comparisons: `msg.type === "keydown"` becomes
   `msg.type === "key" && msg.phase === "down"`.
3. A helper typed `Extract<Msg, { type: "mousedown" }>` becomes
   `Extract<Msg, { type: "pointer"; phase: "down" }>` (the old form is
   `never` now); `Extract<Msg, { type: "key"; phase: "down" }>` works too.
4. Ignore a kind the sketch does not take with grouped cases that return
   the model: `case "wheel": case "pinch": return model;`. A
   `default: return model;` also type-checks, but canvas-loop's own lint
   wants every kind named. In a page a sketch gets wheel and pinch messages
   only when it exports `gestures`, and key messages only when it exports
   `keys` (an events file still delivers every key, with a warning).
5. Do not change the events file. Transcript lines now read
   `pointer down (200,150) on ball → grab` and `key down r`.
6. Run the type check again (`cli run`, or `bbx figure run` in a box).

## The `html` message

Read this when a type check adds the line
`msg.type "html" was added: popups and buttons send { type: "html" } messages`.

`Msg` gained one more kind, `{ type: "html"; event: "press" | "link" | "close"; key }`
(with `msg` on `link`), sent by the `v.popup` and `v.buttons` nodes a sketch
draws (`docs/html-layer.md`). An exhaustive `switch (msg.type)` in `update`
that does not name it no longer returns on every path.

1. Add `case "html":` to the kinds `update` ignores, returning the model:
   `case "wheel": case "pinch": case "html": return model;`. A sketch that
   draws no popup or buttons never receives one.
2. A `switch` that ends in `default: return model;` needs no change.
3. Events files do not change.
