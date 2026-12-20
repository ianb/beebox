# Migrating a figure to the December 2026 API: what no error tells you

*Written 14 December 2026. A historical record: it adds to the migration
guides of 13 and 14 December ([SVG vocabulary](2026-12-13-migration-svg-vocabulary.md),
[one group call](2026-12-13-migration-group.md), [names](2026-12-13-migration-names.md),
[figure directories](2026-12-14-migration-figure-directories.md),
[runs and wake](2026-12-14-migration-runs-and-wake.md),
[accepts](2026-12-14-migration-accepts.md)) and does not replace them. If
dapple has moved on since, the [changelog](../CHANGELOG.md) has what came
after.*

Five agents migrated 33 figures in another repository to the December
2026 API and reported where they lost time or could have shipped a wrong
figure. The owner, 14 December 2026, about that report: "This is
something we should fix in this stream". This file is the part of the fix
that is guidance. What changed in dapple itself is in the changelog under
the same date. The choice of what to fix in code and what to state here
was the agent's (Claude).

The same day the owner said "also the migration has finished and we can do
the hint purge here", so dapple no longer explains a retired name: it
fails as any unknown name does. After that purge these guides are the only
place that maps an old spelling to a new one.

## Changes that raise no error

Render the figure before and after and compare the images. Nothing else
finds these four.

### An angle still in radians

Every angle dapple takes is in degrees. A radian value type-checks and
draws a turn about 57 times too small.

```ts
// Before: radians
d.group({ rotate: Math.atan2(dy, dx) }, arrow)
d.group({ rotate: -0.18 }, card)
// After: degrees
d.group({ rotate: Math.atan2(dy, dx) * 180 / Math.PI }, arrow)
d.group({ rotate: -10.31 }, card)
```

How to spot one: search the figure for `rotate`, `skew`, `arc`,
`direction`, `cone`, `angle`, `heading`, `spread`, `polar` and pose data,
and at each look for `Math.PI`, `Math.atan2` or a constant under about 7
(a full turn is 6.28 radians). In the image, a part that should turn
barely moves. dapple gives no warning because a small number of degrees is
also a correct figure. Deciding against a warning was the agent's choice.

### A group that needs `isolate: true`

An old `group` always drew into its own layer. Now a group does so only
with opacity below 1, a blend, effects, lighting or its own clip.

```ts
// Before: the multiply child darkened only the group's own drawing
d.group({}, [paper, d.rect(0, 0, 80, 40, { fill: "#888", blend: "multiply" })])
// After: the same picture
d.group({ isolate: true }, [paper, d.rect(0, 0, 80, 40, { fill: "#888", blend: "multiply" })])
```

How to spot one: any old `group` whose children use `blend`, `erase`,
`smudge` or wet paint, or whose opacity reaches exactly 1 in some frames.
Add `isolate: true` to every migrated `group` first, then remove it only
where the images stay the same.

### `strokeMiterlimit` is 4, where it was 10

The default is SVG's. A miter corner sharper than about 29° is now cut to
a bevel; before, only one sharper than about 11.5° was. Three of the 33
figures changed at sharp corners. For the old look, give the shape
`strokeMiterlimit: 10`. The default is listed in
[draw-styles](../docs/draw-styles.md).

### A figure with no `size` export runs at 400×300

`size` is optional and 400×300 is the documented default, so a figure
that lost its size (the old export was named `canvas`) still runs. From
14 December the transcript's header says so:
`- logical size: 400x300 (the default: the figure exports no size; set it with export const size = { width, height })`.
It is a note in the header, not a warning: a five-line still that relies
on the default is a correct figure. That was the agent's choice.

## Scripts and messages

### A scripted `mouseup` the figure does not declare

With `pointer: ["down"]` the figure takes presses only, and an inputs
file that still has `mouseup` lines fails the run:

```
Invalid inputs file: input[1] mouseup in sequence is not allowed by accepts. figure.ts accepts.pointer is ["down"]. mouseup needs "up", "drag" or "click". In accepts use pointer: ["down", "up"] and handle phase "up" in update. For a press alone, keep mousedown and omit mouseup.
```

Either fix is right: delete the `mouseup` lines from the script, or
declare `"up"` and handle `phase: "up"`. An old figure that acted on the
press and ignored the release wants the first.

### A figure with only buttons has a `Msg` that is only the button

`Msg<typeof accepts>` holds only the messages the figure declared. With
no time, pointer or keys and one button param, it is
`{ type: "button"; name: … }`.

```ts
// Before: needed, since ticks and pointer messages also arrived
if (msg.type !== "button") return model;
return { ...model, count: model.count + 1 };
// After: the guard can never be true
return { ...model, count: model.count + 1 };
```

A guard that names a type the figure does not declare is a type error
(`TS2367: This comparison appears to be unintentional because the types
'"button"' and '"tick"' have no overlap`), so those cannot be missed. A
guard on the one type that remains is silent dead code. It is harmless;
remove it when you see it. dapple's type check does not look for it. A
project that lints its figures with `@typescript-eslint/no-unnecessary-condition`
gets it reported.

## Type errors worth knowing

- **`accepts.… must retain a literal type`.** The message names the field
  and the type it found. The cause is a value whose type widened before it
  reached `accepts`: a default from a constant annotated `string`, or keys
  from a `readonly string[]`. Declare the shared constant `as const`
  (`export const KEYS = ["a", "b", "Enter"] as const`) and use it directly:
  `keys: KEYS`, `options: TONES`, `default: TONES[0]` all keep their
  literal types through an import.
- **`'() => void' is not assignable to … 'Drawing'`.** A `clip`, `group`,
  `mask` or `paper` took a callback where it takes its children. Pass the
  drawings: `d.clip(shape, [d.rect(…), d.circle(…)])`. From 14 December
  the error carries that line.
- **`fontWeight`** takes `"normal"`, `"bold"` or a number. Text, style,
  group, use, row and column options also take an explicit `undefined`
  under `exactOptionalPropertyTypes`, so `fontWeight: bold ? "bold" : undefined`
  is fine.

## A symbol is not pixel-identical to the same art inline

A run that rebuilds static art each tick warns and suggests `d.symbol`.
Moving text and shapes into a symbol changed about 9,400 pixels per
capture in one migrated figure. That is expected: a use lands on whole
device pixels, slanted edges are sampled differently, and text can differ
by 1 in 255. The amounts are in
[draw-symbols](../docs/draw-symbols.md#the-same-art-inline) and
[EXPERIMENTS.md](https://github.com/ianb/dapple/blob/main/EXPERIMENTS.md).
When migrating against old frames, leave art inline until the comparison
passes, then move it into symbols as a separate step and compare again.

## The transcript reads differently

Two changes a line-by-line comparison of transcripts meets. Both were
deliberate, and neither was restored (the agent's decision, from the
commit records).

- **Pointer lines no longer print a click count (`×2`).** The count went
  with declared inputs (`ee2c5a0b`, 14 December): it was computed from
  elapsed ticks, a hidden dependence on time, and a figure without time
  could not have one. A pointer message has no `clicks` field now, so the
  transcript omits nothing the figure can read. Count presses in the
  model.
- **The hint `picture "…" was placed at a scale or turn it has no kept
  image for` is gone**, and with it the capture it caused. It was removed
  on 13 December (`365ecdac`) because it predicted raster misses by scale,
  which was wrong once flat symbols were drawn from geometry. A capture
  that existed only because of that hint has no replacement; pin the tick
  with a `snapshot` input if the comparison needs it.
