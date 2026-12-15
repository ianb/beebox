[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Making something glow
<!-- Produced from dapple/facts/effect-glow.yaml at threshold topic; edit the base, not this file. -->

`effects: { glow }`, `material: { emissive: 1 }`, `d.light`.

## Three tools

Three tools, often used together:

- **A glow effect** (`effects: { glow }`) puts a colored halo around a shape
  or group. It does not light anything else.
- **An emissive material** (`material: { emissive: 1 }`) keeps a shape's own
  color inside a lit group, however dark the lighting.
- **A light** (`d.light`) lights the shapes around it in a lit group.

## Glow strength

A glow is the shape's silhouette blurred, so its strength comes from the
shape's area: a blur many times wider than the shape spreads it too thin to
see. For a small flame, keep `blur` near the flame's size and raise
`strength`, or glow a larger soft shape around it:

```ts
d.circle(lx, ly, 14, { fill: "rgba(255,190,90,0.5)", effects: { glow: { blur: 16, color: "#ff9a2e", strength: 4 } } })
```

Halos add up. Over many small lights, the blurred silhouette tends toward the
share of the area the lights cover, so the halo becomes an even haze over
everything around them. 35 windows of 10×14 px, 26 px apart, each with
`blur: 10`, lay a quarter-strength orange haze over the whole facade, yet one
such window alone barely shows a halo. For each of many small lights to get
its own halo, keep `blur` near half the light's size and raise `strength`,
and put the lights in one group so one glow draws them all:

```ts
d.group({ effects: { glow: { blur: 4, color: "#ff9a30", strength: 3 } } }, litWindows.map((w) => d.rect(w.x, w.y, w.w, w.h, WINDOW)))
```

## A lit lamp

A lit lamp: the flame is an emissive shape with a glow, and a light sits at
the flame.

```ts
const FLAME: Style = { fill: "#ffd27a", material: { emissive: 1 }, effects: { glow: { blur: 14, color: "#ffb347", strength: 3 } } };

d.group({ lighting: { ambient: "#2e3448" } }, [
  drawRoom(d),
  d.circle(240, 110, 8, FLAME),
  d.light({ kind: "point", at: [240, 110], height: 120, energy: 1.5, color: "#ffd9a0" }),
])
```

A group's own glow is drawn beneath the group, so its wash does not paint over
it. A shape's glow inside a washed group is part of the group's drawing, so
the wash paints over it. To keep a flame's glow clean, draw the flame after
the washed group, outside it.

Examples: [`effects`](../src/examples/effects/figure.ts) — a lamp glow composited with `screen`; [`night-room`](../src/examples/night-room/figure.ts) — an emissive lamp shade with a light at it.
