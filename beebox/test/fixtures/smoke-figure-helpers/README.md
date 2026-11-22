# Smoke fixture: a figure using canvas-loop's helper modules and images

Copied into the box the release smoke test installs from the tarball
(`beebox/src/scripts/smoke-external-box.ts`, `figureUsesHelpers`). The figure
imports a value from every helper subpath (`@ianbicking/canvas-loop/motion`,
`/random`, `/geometry`, `/color`, `/creature`), directly and through shared box
code it imports as `@/src/lib/helper-shapes.js`, and runs with the installed `bbx figure run`.
It draws four images: `checker.png`, `stripe.webp` and `photo.jpg` (stored 8×4
with EXIF orientation 6, drawn 4×8) imported beside it, and `src/lib/bar.png`
imported by `@/` (the shared code imports it too, for the box's tsc).

It is a box, not Bee Box test code: `beebox/tsconfig.typecheck.json` leaves it
out of the backend type check, which has no box `@/` alias.
