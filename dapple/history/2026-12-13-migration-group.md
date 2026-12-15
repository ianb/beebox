# Migrating a sketch to one group call

On 13 December 2026 `v.group` became SVG's `<g>` and `v.at` was removed.
That was Claude's decision with Astra, at the owner's request to decide
from evidence; Claude's brief to Astra said "`at` is removed, not aliased.
Structured transform fields are the one spelling." The
[vocabulary record](2026-12-13-vocabulary/README.md) gives the reasoning.

Apply both rules to the original calls in one pass. If editing by hand,
handle the old groups first.

| Original | Preserves the drawing |
| --- | --- |
| `v.at(o, children)` | `v.group(o, children)` |
| `v.group(o, children)` | `v.group({ ...o, isolate: true }, children)` |

Keep the existing nesting. For example, a rotation around a faded group
still surrounds its effects and clip. Use `rotate: 30, pivot: [80, 60]`
for a turn about a point.

The flag is redundant if every draw already supplies opacity below 1,
a non-normal blend, effects, lighting or the group's own clip. Keep it
for dynamic options during migration. At exactly 1 a fade alone stops
isolating, so a multiply child can suddenly see earlier artwork.

For a plain group, drop the flag only after checking the pixels across
frames and inputs, especially where children blend, erase, smudge or
pick up wet paint. A separate `v.clip` leaves the backdrop accessible.
Astra chose to treat `isolate: false` as automatic so a group with opacity
below 1 always fades as a unit.
