# Lighting
<!-- Produced from canvas-loop/facts/light.yaml at threshold topic; edit the base, not this file. -->

`lighting` on a group, `v.light`, `material` (`bevel`, `shine`, `castsShadow`).

## Lit groups

A group with `lighting` is lit by the lights inside it:

```ts
v.group({ lighting: { ambient: "#2e3448", shadows: "soft" } }, [
  v.rect(0, 0, 480, 300, { fill: "#d8cbb3" }),                                  // a floor
  v.rect(200, 180, 60, 40, { fill: "#8b5a2b", material: { castsShadow: 40, bevel: 4 } }),
  v.light({ kind: "point", at: [240, 110], height: 120, energy: 1.5 }),
])
```

- **`lighting`:** `ambient` (the light everywhere, default `"#4d4d4d"`),
  `shadows` (`"none"`, `"hard"`, `"soft"`, default soft), `exposure` (stops,
  default 0), `toneCurve` (0..1, default 0: lit colour clips at white; toward
  1, deeper shadows and highlights that roll off).
- **`v.light({ kind, at?, height?, color?, energy?, reach?, direction?, cone? })`:**
  `kind` is `"point"`, `"spot"` or `"directional"`. `at` is in the
  coordinates around the call. `height` above the page (default 80): higher
  gives a wider, softer pool and shorter shadows. `energy` default 1,
  `reach` (where it fades out) default 400. `direction` (spot, directional)
  is radians from +x, clockwise, as `arc` (default π/2, down); `cone` is a
  spot's half-angle (default π/6). A directional light's `height` is its
  slope: 100 is 45°.
- **Starting values:** ambient `"#2e3448"` and a point light at `height: 120`,
  `energy: 1.5` show a lamp's pool on the first render. `run --scene` prints
  each light's peak: `peak +0.83 below (240,110), over ambient 0.20 (a white
  floor there: 0.49 → 1.00)`. A peak several times the ambient reads as a
  pool; one near the ambient barely shows.
- **`material`** in a style: `bevel` (rounded edges, pixels), `relief` (0..1,
  how far the surface rises), `shine` (highlights, 0..1), `emissive` (0..1),
  `castsShadow` (`true` stands 32 pixels above the page, or a height up to
  1024: taller casts longer), `receivesShadow: false` (no shadow falls on it:
  a sky behind a figure in a side view). A shape with no material is flat
  matte. Outside a lit group, materials are ignored.
- A light lights only the nearest lit group around it, including inside
  pictures placed there: a picture holding a lamp brings its light. A light
  outside any lit group, or in mask art, does nothing and warns. A lit group
  with no light warns.
- `v.place(picture, x, y, { material })` gives that material to the
  picture's shapes that have none, so an unlit drawing can cast shadows.
- A lit group inside a lit group is lit only by its own lights; to the outer
  group its result counts as emissive.
- Lighting comes before the group's effects, so a wash paints over the lit
  result. To light several parts that each have their own wash with one
  light, put them in one lit group, give each part its wash as an inner group,
  and put the lights in the outer group.

Example: [`night-room`](../src/examples/night-room-tea.ts) — a lit room: lights, materials, caster heights, tone curve, a flickering lamp.
