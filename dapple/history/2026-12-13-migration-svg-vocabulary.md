# Migrating a sketch to the SVG vocabulary and regions

*Written 13 December 2026, for the changes merged that day (`daf779e`).
A historical record: it describes one migration and why it happened. If
dapple has moved on since, the [changelog](../CHANGELOG.md) has what came
after.*

Read this when a sketch written before 13 December 2026 fails its type
check on a style or text option, draws rotations about 57 times too small,
or uses `v.still`, `triangle` or `ellipseGradient`.

## Why

dapple's drawing calls took names from Canvas2D and p5. Agents write SVG
fluently, so the calls now take SVG's names and meanings where they fit.
The owner's decisions, from comments on the review of 13 December 2026:
on angles, "my preference is degrees, with the caveat some built in things
use radians"; on SVG stroke and font names, "Yes migrate"; on stills,
"Seems ok to remove"; and on compatibility in general, "it's ok to make
breaking changes, even big ones." No old spelling was kept as an alias.

## Names

| Old | New |
| --- | --- |
| `weight` | `strokeWidth` |
| `cap` | `strokeLinecap` |
| `join` | `strokeLinejoin` |
| `miterLimit` | `strokeMiterlimit` |
| `dash` | `strokeDasharray` |
| `dashOffset` | `strokeDashoffset` |
| text `size` | `fontSize` |
| text `font` | `fontFamily` |
| text `style: "bold"` | `fontWeight: "bold"` (or a number, 1 to 1000) |
| text `style: "italic"` | `fontStyle: "italic"` |
| text `style: "bold italic"` | `fontWeight: "bold", fontStyle: "italic"` |
| `v.triangle(x1, y1, x2, y2, x3, y3, style)` | `v.polygon([[x1, y1], [x2, y2], [x3, y3]], style)` |
| `ellipseGradient(x, y, rx, ry, stops)` | `radialGradient(x, y, rx, ry, stops)` |
| path tuples `move`, `line`, `quad`, `bezier`, `close` | `M`, `L`, `Q`, `C`, `Z` |

Brush options that are not SVG ideas keep their names (`sizeByPressure`,
`sizeJitter`, `thinning`, `tip`, `spacing`, `scatter`, bristle `spread`).

Watch for `size`, `font`, `style` and `weight` keys that are not text or
stroke options (a model field, a param): those do not change.

## Angles are degrees

Every angle in dapple's API is now in degrees, clockwise from +x on
screen. Only JavaScript's own `Math` functions stay in radians.

| Call | What changed |
| --- | --- |
| `v.at({ rotate, skew })`, `toCanvas` transforms | degrees |
| `arc`, `arcSweep`, `ellipseContour` | degree inputs and sweeps |
| `hatching.angle` | degrees, default 45 |
| light `direction`, `cone` | degrees, defaults 90 and 30 |
| `angle` (helper) | returns degrees |
| `polar`, `ring.start`, `rotate` (helpers) | take degrees |
| `fitCurve.cornerAngle` | degrees |
| `poseRig`, `blendPose` | degree poses |
| `walk`, `walkAt`, `walkGait` | degree headings |
| `emit.angle`, `emit.spread`, particle `heading` | degrees |

A value computed with `Math.atan2` needs `* 180 / Math.PI` before it goes
to one of these; a degree value needs `* Math.PI / 180` before it goes to
`Math.cos` or `Math.sin`. A constant such as `rotate: -0.18` becomes
`rotate: -10.31324`. Pose and rig data written as numbers are easy to
miss: the docs review of 13 December found one such example still in
radian-sized values.

## Behaviour

- `fill: "none"` and `stroke: "none"` mean no paint and no hit area.
  `"transparent"` still takes clicks.
- `strokeMiterlimit` defaults to 4 (it was 10), so some sharp corners are
  cut off. Give a shape `strokeMiterlimit: 10` to keep its points; the
  gallery's Cavern Saucer does this for its crystals.
- A `strokeDasharray` of all zeros draws a solid line (it was an error).
- A self-crossing outline whose loops wind in opposite directions now
  fills both loops, as SVG's nonzero rule does.
- `v.path`, `v.clip`, a group's `clip` and `inPath` also take SVG path
  data as a string: `v.path("M10 20 C30 0 50 0 70 20 Z", style)`.
- New, nothing to migrate: `v.polyline`, `fillRule`, `clipRule`, and
  `preserveAspectRatio` on a boxed `v.image`.

## Stills and tiles are gone

`v.still`, `export const stills` and the per-frame tile limit are removed.
A backdrop is an ordinary picture. A large drawing groups its subjects
with [`regions`](../docs/regions.md) instead of cutting itself into square
tiles; what the measurements showed is in
[EXPERIMENTS.md](../EXPERIMENTS.md). `cli partmap` data made before the
path-tag change must be regenerated.

## Checking a migrated sketch

Render it before and after and compare frames: `cli run` reproduces exact
pixels. The renames and the angle conversion change no pixel. Expect
differences only at sharp stroke corners (the miter limit) and where an
outline crosses itself. The whole gallery was migrated this way.

## Status of other code

- **This repository**: migrated; examples, gallery and site.
- **Bee Box and its boxes**: not migrated, on purpose. Bee Box pins an
  older dapple and keeps working. The owner, 13 December 2026: "We should
  just go through all these big changes, shelve migration for when we're
  really done, and I should sign off on that, including doing another 'are
  we really done'". What Bee Box must remove for stills is listed in
  [the regions plan](2026-12-13-regions-plan.md), "Bee Box, when it next updates
  its pinned dapple". The vocabulary work begun the same day may rename
  more before that migration happens; this file will then need a sequel,
  not an edit.
