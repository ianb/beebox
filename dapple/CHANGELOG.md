# Changelog

`@ianb/dapple` is EXPERIMENTAL: the API moves as agent exercises teach
us more. Every change lands here — hand-written and terse.

## Unreleased

- On a device that cannot blend 32-bit floats, a shape that overlaps itself
  many times in one pixel (from about 16 windings) draws as it does
  elsewhere, as long as at most 255 edges reach the pixel. Its edges and holes
  used to come out wrong. Coverage pages there now take 8 bytes a pixel
  instead of 2 (4 on other devices).

- `strokeLinecap`, `strokeLinejoin` and `strokeMiterlimit` on a brushed
  stroke do nothing, and headless runs now warn about it. A fading ink
  stroke still refuses them.

- The faint-mark warning skips a mark that its clip hides completely, such
  as a loose dab just outside the face it is clipped to. For a faint
  mark inside a clip, the warning says that the clip may be the cause.

- A figure whose GPU device is lost while it is still loading now shows the
  notice and draws again when it next comes into view. It used to keep the
  dead device and stay blank.

- `MountHandle.pointAt(event)` returns where a DOM event is in the figure,
  `{ x, y, width, height, targets }`, without the figure hearing it, and
  `teaRun` takes `mark: [x, y]`, which rings that point in each image. With
  `recording()`, a host can take a comment on a point of a figure and render
  it again. The Bee Box owner, 21 December 2026: "If I click select, and
  click in a dapple figure, it should share the figure and its state".

- `size` may be a function of the params a figure starts with: `export
  const size = (p: ParamValues<typeof accepts.params>) => ({ width: 300,
  height: 40 * p.rows })`. It is called once, before `init`, with the
  defaults under a moment's params, `--param`, a link's values or
  `initialParams`. A later param change does not resize the figure; a host
  mounts it again. The manifest records the size at the default params
  with `"fromParams": true`, each moment is drawn at its own size, and the
  transcript's size line says when the size came from params.
  `figureSize(module, params)` and `defaultParams(decl)` are exported from
  `@ianb/dapple/browser` and `@ianb/dapple/headless` for hosts. The owner,
  14 December 2026: "Yes, seems reasonable".
- **Breaking for hosts.** A loaded module's `size` can be a function: read
  it with `figureSize`, not `module.size ?? default`. `mountFigure` throws
  for a `size` that is not finite and positive.
- A text param takes `suggestions`, a list of strings the box offers as
  an HTML `<datalist>` does: `{ type: "text", default: "warm", suggestions:
  ["warm", "cool"] }`. The value is still any string within `maxLength`,
  and a link or host can set one that is not listed. The built-in panel,
  `<DappleFigure>`'s panel and a `d.control` box all show the list.
  `suggestions` with `multiline` is an error. The owner, 14 December 2026:
  "Sure, seems interesting".
- **Breaking.** The `today` line in an inputs file is gone (the owner, 14
  December 2026: "oh, just get rid of today."). `{"type":"today"}` now
  fails as any unknown input type does, a browser recording of a figure
  without a clock starts with no date line, and `parseTeaScript` returns no
  `today`. `runToday` takes the `--date` value alone. `u.today`, which only
  a figure without typed `accepts` could reach, is removed with it (the
  agent's reading of the same instruction). A date comes from `--date`,
  `--clock` and `--zone`, a recording's `clock-start`, a moment's `clock`
  or the mount's `today`, `clock` and `zone` options, and a figure reads it
  as `u.clock.date`.
- **Breaking.** The hints for retired names are gone (the owner, 14
  December 2026: "the migration has finished and we can do the hint purge
  here"). An old spelling now fails as any unknown name does: a type error
  such as `Property 'cache' does not exist on type 'DrawTools'`, `Unknown
  option '--events'`, `unknown field manifest.inputs`, with nothing about
  what it used to be. Removed with them: `RemovedCallError` (from
  `@ianb/dapple/browser`), `MSG_MIGRATION_DOC`, `msgMigrationHint`,
  `htmlMigrationHint` and the `migrationDoc` option (from
  `@ianb/dapple/sketch-check`), the checks for the `canvas`, `activity`,
  `inputs`, `params`, `keys`, `gestures`, `hint`, `hintCorner` and `setup`
  exports (an export dapple does not know is ignored), and `u.today`'s
  message. The guides in `history/` are the map from old to new.
- A `draw` that returns nothing fails with `draw returned nothing. Return
  the drawing: …`, and a function passed where children go (a `clip`,
  `group`, `mask` or `paper` body, a list entry) with `a function is not a
  drawing. Pass the drawings themselves…`; the type check adds the same
  line under `'() => void' is not assignable to … 'Drawing'`. A region
  without a `cullBox` is told what a box is.
- Text, style, group, use, image-box, row and column options take an
  explicit `undefined` under `exactOptionalPropertyTypes`, with the
  meaning of leaving the option out (`fontWeight: bold ? "bold" :
  undefined`). Text options set to `undefined` used to replace the
  default at run time; they now keep it.
- A run of a figure with no `size` export says so in the transcript's
  header: `logical size: 400x300 (the default: the figure exports no
  size; set it with export const size = { width, height })`.
- [Symbols](docs/draw-symbols.md#the-same-art-inline) says how a symbol
  differs from the same nodes drawn inline (its place rounds to whole
  device pixels, slanted edges are sampled at four points a pixel, text
  can differ by 1 in 255), with measured amounts. The warning that `draw`
  rebuilt the same nodes now says so and links there.
- [What no error tells a migrating figure](history/2026-12-14-migration-findings.md):
  radians, `isolate`, the miter limit, a missing `size`, scripted
  `mouseup`, dead `msg.type` guards and transcript differences, from the
  migration of 33 figures.
- A mount can start live at a manifest moment: `mountFigure` and
  `attachFigure` take `moment` (a name in `manifest.moments`, or the
  recipe) and `momentInputs` (the parsed inputs file). The figure takes
  the recipe's params, seed, clock and motion, folds its inputs up to `at`
  without drawing, draws once and waits paused (`autoplay: true` plays
  on). The plan is the headless runner's (`src/headless/moment-plan.ts`),
  and every example moment is checked to reach the same model and params
  both ways.
- The mount handle carries the transport for a host with its own
  controls: `paused`, `setPaused`, `tick`, `furthestTick`, `seed`,
  `params`, `restart(seed?)`, `seek(tick)` and `recording()`. A seek back
  replays the recording from a checkpoint; a seek past the furthest tick
  folds ticks with no inputs. Later recorded inputs are kept, and play
  again (`onEvent` entries with `replayed: true`), until a new input at an
  earlier tick drops them. `recording()` gives `{ seed, tick, at, exact,
  params, inputs }` for saving a moment.
  ([docs](docs/embed-html.md#time-and-moments-from-the-page))
- Breaking: `Runtime.restart(seed?)` keeps the seed by default.
  `Runtime.inputsJSON()` gives the inputs of the state now, which after a
  seek back is less than all recorded. A new input made after a seek back
  drops the inputs recorded after it. `validateRun` reads only the fields
  it checks (`RunCheck`).
- Breaking, live play: once time moves past a tick, the state there is what
  the next pointer hits, also when inputs were made at that tick while the
  figure was paused and no tick was due after it (it was so only for
  figures with a clock). `atRest` is false while recorded inputs wait
  ahead. `restart(seed)` with a new seed reseeds `d.noise` too.
- An untimed moment's `at` no longer counts a `rest` line as an input
  (a snapshot never counted). A mount given a recorded `clock-start`
  keeps its civil reading (`reading` beside `clock` in the mount options).
- `dapple run --param name=value` (repeatable) sets starting params,
  checked as a moment's are; with `--moment` it replaces that param of the
  recipe.
- SVG: a clipped group drawn as one layer now starts with an unpainted
  `<rect>` over the clip. Chrome then keeps the group out of its compositor:
  on a 10,000-element map a panned frame went from 49 ms to 8 ms. A clip
  around one shape painted once has no layer. SVG with clips changes by
  those bytes; other SVG is unchanged.
- `run` suggests `sheet` after writing more than two snapshots.
- `fontWeight` takes `"normal"` (400) as well as `"bold"` and a number.
- When a value in `accepts` loses its literal type, the type check names
  the field and the type it found (for example
  `accepts.params.tone.default … its type is string`).
- `manifestFacts(module)` (`@ianb/dapple/headless`) returns the generated
  fields of `dapple.json` for a module the host loaded itself.
  `validateManifest` is also exported from `@ianb/dapple/sketch-check`,
  which does not load the runner.
- For a figure migrated from before 12 December 2026, frames can differ
  from the old ones without any error in the migration, in four more ways
  than the migration guide of 13 December lists: turned text is sharper
  (glyphs are rasterized at their angle, `ddb1c6aa`); `effects: { paper }`
  and wash granulation have a different grain (the paper repeats every 256
  px, `9f18ea34`); the seven redrawn brush presets; and, for much older
  figures, `circle` and `ellipse` take radii where they once took
  diameters, with no error. Found while migrating Bee Box's box figures.

- [Start](docs/start.md) with a working pinwheel, then find the
  [message table](docs/input-messages.md#message-types) or copy the
  [HTML host](docs/embed-html.md) to put it on your page.

- `Style.opacity` fades the whole shape once, including overlapping fill
  and stroke. Single paints need no extra layer.
- `dapple run` lists image paths, explains rejected pointer inputs and
  accepts `rest` as a snapshot without time. Rare faint bristle marks in
  painted textures no longer warn. `dapple page` flags possible scrolling.
- Installed guides and help use the package command. `agent-setup` reads
  the project lockfile. Repository instructions stay in the checkout.
  TypeScript hosts can import `@ianb/dapple/browser/figure.css` for side effects.
- [`d.callouts`](docs/callouts.md) draws diagram labels and leaders in two
  columns and warns about conflicts. `d.placeLabels` and `u.placeLabels`
  return the positions and problems as data.

- **Breaking visual change.** Seven brush presets look different. `marker`
  has a chisel tip and limited build-up, `pencil` lays graphite, `chalk` skips
  paper valleys and `wash` lays a smooth, feathered tint. `bristle` draws dry
  tracks, `acrylic` runs dry sooner and `gouache` tapers without ridges.
  `grain` has no effect on marker, wash or dry bristle. Sharp corners in
  `oil` also turn more smoothly.
- `oil` strokes taper into fine, dry streaks as pressure eases off. Light
  starts and bristles that run dry before lift-off also taper smoothly.
- `cli svg <figure-dir> [--moment <name>] [--out file.svg]` exports one
  drawing without a GPU. Both SVG export paths include manifest titles and
  descriptions. SVG now draws erase masks, pressure strokes, stamped brushes,
  glow, shadow, color adjustments and approximations of wash and hatching.
  [Renderer coverage](docs/svg.md) lists differences and all 17 blend modes.
- **Breaking.** In `renderers.accepted`, remove `erase`, replace `effects`
  with `shader` where needed and replace `brush` with the specific omissions
  you accept (`bristle`, `smudge`, `wet`). `lighting` remains valid.
- **Breaking.** The figure export, generated manifest field and mount
  property `inputs` are now `accepts`. Rename `InputsDecl` to `AcceptsDecl`.
  Replace `pointer: ["hold"]` with `pointer: ["down", "up"]`. Use `["up"]`
  for release alone. Inputs files and a moment’s `inputs` keep their names.
  See the [migration note](history/2026-12-14-migration-accepts.md).

- **Breaking.** A declared `clock` now sends a `clock` message when the
  visible reading changes, including midnight for `"date"`. Handle it in
  exhaustive switches. Choose date, hour, minute or second. Recordings
  preserve civil readings and their zone. Pin headless runs with `--clock`
  and `--zone` or use `--date` alone. See [Wall clock](docs/contract.md#wall-clock).
- Manifest checks no longer copy a whole bundle into each audited stack
  or keep it in the module cache. The first guide now includes two complete
  figures and the run command. Command help links to the relevant section.

- **Breaking.** Pass a figure directory to `run`, `page`, `perf` and
  `manifest`. Put the entry in `figure.ts` and metadata, moments and renderer
  choices in `dapple.json`. Missing `accepts` means no inputs. Separate input
  exports are errors. See the [migration guide](history/2026-12-14-migration-figure-directories.md).
- Untimed figures with a supported first drawing default to SVG in the browser.
  SVG reports unsupported features and labels named drawings. Mounts use the
  manifest description and only add a focus stop for declared keys. Recordings
  preserve the declared reduced motion preference.
- Frame cost warnings apply to continuous time and consecutive requested ticks.
  Timing still measures input responses.

- **Breaking.** Figures with omitted or `"none"` time in `accepts` take
  sequences without tick numbers and reject `--ticks`. Tick 0 hits the
  initial drawing. `"request"` requires `wake`. Use `advance` to inspect
  motion or `--ticks` to bound a continuous run. `sound` runs after
  initialization and input batches and supports `at: "now"`. Use
  `captures.json` for holds and untimed names. See the
  [migration note](history/2026-12-14-migration-runs-and-wake.md).

- **Breaking.** Declare dependencies in one `accepts` export, including
  settings, buttons, keys, gestures and hints. Use `Msg<typeof accepts>`
  and `UpdateTools<typeof accepts>`. Opt into ticks, seeded randomness,
  `u.clock.date`, reduced motion and setting notifications.
  Undeclared scripted actions fail. Declared pointers have no click count.
  `cli manifest`
  generates or checks the versioned mirror. See [the contract](docs/contract.md).

- **Breaking.** Record with `d.symbol` and draw with `d.use` (formerly
  `d.picture` and `d.place`). `DrawingSymbol` replaces `Picture` for recordings,
  loaded images and pixel blocks. Use `DrawingSymbolOptions`, `UseOptions`,
  the region camera's `use` option, `collectSymbolCosts` and `symbolCosts()`.
  See [Symbols](docs/draw-symbols.md).
- **Project skills.** `agent-setup --apply skill` links the skill under both
  `.claude/skills` and `.agents/skills`. Add `--copy` for tools that need a
  local copy. Copies do not track package updates.

- **Breaking.** `DrawTools` (`d`), `UpdateTools` (`u`), `size`, `summary`,
  `button` events and `press(name)`. Regions use `cullBox`, `referenceWidth`,
  `minWidthPx` and `fadeOverPx`. Hosts use `mountFigure`, `attachFigure`,
  `<DappleFigure>`, `dappleHandle` and `dapple-handle-ready`.
  [Full rename table](history/2026-12-13-migration-names.md).

- **Breaking.** `d.group(options, children)` replaces `d.at`. Groups draw
  directly onto earlier artwork unless opacity below 1, a non-normal
  blend, effects, lighting, their own clip or `isolate: true` makes them
  composite as one. To preserve an old group's behavior, add
  `isolate: true`. See [Migrating groups](history/2026-12-13-migration-group.md).

- **SVG shapes and clips.** `d.polyline(points, style)` strokes an open
  line and fills back to the start, as open paths already did. Set
  `fillRule: "evenodd"` for holes independent of direction. Clips take
  `clipRule` in the third argument of `d.clip` or beside a group's `clip`.
  Both default to `"nonzero"`. GPU fills now keep self-crossing outlines
  whose signed areas cancel.
- **Image boxes.** `d.image(name, { width, height, preserveAspectRatio })`
  draws the image fitted as in SVG (default `"xMidYMid meet"`). The one-argument
  call returns a `DrawingSymbol`.

- **Breaking. SVG names and degrees.** `weight` → `strokeWidth`, `cap` →
  `strokeLinecap`, `join` → `strokeLinejoin`, `miterLimit` → `strokeMiterlimit`
  (default 4), `dash` → `strokeDasharray` (all zeros draw solid), `dashOffset`
  → `strokeDashoffset`. Text `size` → `fontSize`, `font` → `fontFamily`, `style`
  → `fontWeight` and `fontStyle`. `triangle` → `polygon`, `ellipseGradient` →
  `radialGradient`. Angles use degrees. `"none"` turns off fill or stroke.

- **SVG path strings.** `d.path("M10 20 C30 0 50 0 70 20 Z", style)`,
  `d.clip`, a group's `clip` and `inPath` read SVG path data, arcs included.
  **Breaking** for computed paths. The five `PathCommand` tags are now
  `M`, `L`, `Q`, `C`, `Z` in place of `move`, `line`, `quad`, `bezier`,
  `close`. Regenerate old `cli partmap` data. SVG keeps path coordinates
  at full precision for deep zoom.
- **`@ianb/dapple/regions`.** Declare bounded drawings in paint order.
  `regions` draws those in view and adds detail by on-screen width, with
  an optional fade. Testing checks the bounds (docs/regions.md).
- **Large symbols on the GPU.** Only visible runs compile and draw.
  The renderer reuses a layer while its transform and visible
  area stay fixed. Mesh chunks are shared by recorded run and flattening
  step. Dense small fills can show the difference between four-sample
  mesh edges and the area coverage of tiles (RENDERER.md).
- **Powderhorn Picture Book.** Pinch stays where the gesture ends.
  Zoom buttons still glide. The overview fades into regional tree canopy
  outlines up close. Winter colors no longer require full-view image crops.
- **Live SVG** keeps symbols' `<use>` elements across layer splits.
  It drops a definition no frame has used for 600 frames, and keeps no
  count limit: in Chrome a limit only made revisits slower.
- **Errors at the sketch call.** Shapes, clips and text options are checked
  there. Negative corner radii are refused. Symbol keys starting with
  `regions:` or `detail:` are reserved, and two region sets cannot
  declare the same key in one recorder.
- **SVG drawing rules on both renderers.** Gradient offsets clamp and
  never decrease. Empty gradients paint nothing and coincident endpoints
  or a zero outer radius give the last color. Zero-length strokes show
  round and square caps. Negative-size rounded boxes mirror their corners.
- **Internal renames.** `core/region-layer.ts` is now `core/regions.ts`,
  the point tests moved to `core/point-tests.ts`, and `StillLayers` in
  `gpu/mesh-still.ts` became `PlacementCache` in `gpu/placement-cache.ts`.
- **Stills, the per-frame tile limit and the square-tile recipe are gone.**
  `d.still`, `export const stills` and the backdrop example are removed;
  draw a backdrop as an ordinary symbol, and group parts of a large drawing
  with `regions` (docs/regions.md). A frame now draws every raster tile it
  needs. Bee Box drops its stills support when it next updates.
- **`--scene` outlines are complete, with source lines.** A line now holds
  stroke weight (and cap, join, miter limit, dash when not the default), a
  polygon's or path's first points with a hash of all of them, a line's
  endpoints, gradient stops, a text's box and where its first line starts,
  and effect and material values, so a change to any of them shows in
  `diff -u` of two outlines (a stroke weight 5 to 9 used to be invisible).
  Each node's line ends with `  @file.ts:42`, the sketch line that made it;
  `--no-scene-lines` leaves those out, so a diff after an edit that shifts
  lines shows only the drawing. Hashes cover the exact data (a point moved
  by 0.001 shows), raster content, text line positions, a directional light's
  direction and a non-default paper are printed. `sceneOutline(scene, { colors, sites })`
  replaces `sceneOutline(scene, colors)`.
- **`u.warn` and `d.warn`.** A sketch raises its own warning with
  `u.warn(key, message)` in `update` or `d.warn(key, message)` in `draw`
  (`console` is a type error in a sketch, and `u.log`/`d.log` carry no source
  line and force a frame capture). Headless: one `warn:` line per key and call
  line with the sketch's `file:line`, counted and failing `examples check`,
  forcing no capture; the closing summary and the transcript's last lines list
  each with its frames (`prob-sum: frames 12–40, 29 frames`), and
  `RunResult.warnSummary` holds them. In a browser: one `console.warn` per key.
  The docs no longer say `console.warn` reaches a sketch's transcript.
- **Select params are toggle buttons.** A `select` param is a row of toggle
  buttons, one per option, with native radios underneath. In the generated
  panel (DOM and React) the row wraps when long; placed over the canvas with
  `d.control` it fills the box, and the headless stand-in draws the same
  buttons. Size such a box to fit every option.
- **Help everywhere.** `cli --help`, `cli help <command>` and
  `cli <command> --help` (or `-h`) print each command's usage, what it does
  and its options, from one table the CLI dispatches through; the build
  scripts answer `--help` too. A test runs `--help` on every command and
  every package script.
- **`cli partmap` rigs record joint widths.** Each `RIG` piece has `width`:
  the limb's width where it meets its parent (0 for the root), to size a
  round tab drawn at the pivot. This was the last step of the silhouette
  puppet prototype (`rig.py`) that `cli partmap` did not cover.

## 0.2.0

- **American spelling.** Docs, facts, examples and messages say color,
  center, gray and -ize. No API name changes; the `paint` example's param is
  `color` and its events file names it so. CSS color names in British
  spelling still parse.
- **`v.control` in `<SketchFigure>` and the playground.** Both now place
  the input over the canvas and leave it out of the panel, as `mountSketch`
  does; the playground's Answer box example takes typed answers.

- **BREAKING: popups and buttons over the canvas, and the `html` message.**
  `draw` can return `v.popup(key, anchor, markdown, options)`, a Markdown
  card anchored to a point that a camera's `v.at` moves, and
  `v.buttons(key, anchor, items)`, real buttons and toggles. dapple
  reads the Markdown itself with a pinned `marked` lexer and builds the card
  without `innerHTML`: raw HTML is text; links are `http(s)` or `#msg:`.
  Presses, `#msg:` links and closes reach `update` as `{ type: "html",
  event, key, msg? }`, recorded as `html` events-file lines. Headless runs
  draw a labelled box per node and write its text, links and buttons under
  each frame. `Msg` gained `html`: an exhaustive `update` switch adds
  `case "html":` (`migrations/msg-categories.md`). docs/html-layer.md.
  A press on the figure's buttons or cards engages it, as one on the canvas
  does; Esc over an engaged figure closes its topmost closable card before
  it leaves. `v.escapeMarkdown(text)` puts outside text into a card as
  written.

- **BREAKING: `Msg` groups input by kind.** `update` gets `tick`, `pointer`
  (`phase` `"down"`, `"up"`, `"move"`, `"leave"`), `key` (`phase` `"down"`,
  `"up"`), `wheel`, `pinch`, `param` and `trigger`; the `mousedown`,
  `mouseup`, `mousemove`, `mouseleave`, `keydown` and `keyup` messages are
  gone. Each phase keeps its fields. Events files and browser recordings
  keep their line names, translated on read. Transcript lines read
  `pointer down (200,150) on ball`. A sketch written for the old names fails
  its type check with a line naming `migrations/msg-categories.md`, the
  mechanical migration. An `update` that returns `undefined` for a pointer
  leave is now an error in the browser too.
- **Wheel and pinch.** A sketch that pans or zooms exports
  `gestures = { use: ["wheel", "pinch"], hint?, hintCorner? }`. A pinch (a
  trackpad's Ctrl-wheel) reaches it whenever its figure runs; the wheel only
  while the figure is engaged, as keys are: the cue reads "Click to scroll
  the figure", and before a click the page scrolls. A figure that does not
  take pinch leaves Ctrl-wheel to the page's zoom. A wheel-only figure is
  focusable by a press but no tab stop. Events files script them as `wheel`
  and `pinch` lines; one the sketch does not declare fails the run. Touch
  gestures are not routed yet.
- **A `cli page` figure has a page handle.** Its `.dapple-figure` element's
  `figure` holds `setParam` and `trigger`, and a bubbling `dapple-figure-ready`
  event carries the same object, so page script no longer drives the param
  panel's inputs. Accepted calls record as `param` and `trigger` events.
- **A press on the engaged pill leaves**, as Esc does.
- **`mouseup` lines and `pointer` `up` messages carry `cancelled: true`**
  when the browser took the press (a cancel or a lost capture): not a click.

- **Keys are declared and shown.** A sketch that reads keys exports
  `keys = { use: [...] | "all", hint?, hintCorner? }`. Its figure shows
  "wants keys" (dim corner brackets and a "Click to use keys" pill over the
  canvas) or "engaged" (bright brackets; the pill shows the hint and an Esc
  keycap); keys reach it, and are kept from the page, only while engaged.
  A press, tap or Tab engages; Esc, Tab, a click elsewhere, scrolling away
  or a failure leave. `engage: "page"` (`cli page`, the playground) engages
  once at start. A sketch without `keys` gets no key input and no tab stop.
  `wireInput` is now pointer-only. Replay still delivers every key; `cli
  run` warns about an undeclared one, and the examples check fails on it.
- **Sketch docs in small files.** `docs/start.md` (the contract, core rules
  and an index) and one topic file per feature replace TEA.md and BRUSHES.md.
  They are produced from the facts base in `facts/`. Runtime messages cite a
  topic as `(dapple docs, draw-pictures)`.
- **A host page drives a mounted figure.** `mountSketch` returns its
  teardown with `setParam`, `trigger` and `dispose` on it. Each call is a
  user gesture (unlocks sound) checked like a panel edit; the panel shows
  the new value, and `onParamsChange` reports it and a restart's reset.
  A stopped figure's sound stays closed after a later gesture.
- **Your own shader.** `effects: { shader: { code, inputs } }` runs a WGSL
  `fn shade(px: Pixel) -> vec3f` over each pixel a group drew, after the
  painterly effects. Values come in through `inputs`; loops stop at 256
  iterations per pixel; alpha is kept. A compile error stops a headless run
  naming the group and line; a browser that cannot compile it draws the
  group without it. After a lost device on which a shader ran, shaders stay
  off on the page until reload. A figure whose device is lost during its
  first frame now waits on the lost-device notice instead of failing.
- **`./site-background` and `./bundle`.** `mountFileRoom()` puts the file-room
  sketch behind a page as a fixed canvas that follows the reading pane's
  scroll, and removes itself if it fails or draws under 20 fps. `bundleEntry`
  is exported for builds that ship a bundle as a static asset.
- **Figures sleep in hidden tabs.** A figure whose tab is hidden sleeps as
  one scrolled off screen does: its loop stops at once and its GPU
  resources are freed after two seconds. It wakes when the tab is shown and
  the canvas is in view.
- **A GPU lock and a live page.** `cli`, `examples:check` and the GPU tests
  hold the repo's machine-wide GPU lock (`bin/with-gpu`). `cli page
  <sketch.ts>…` builds one page of live sketches with their controls, a
  frames/s readout and the picture-cost line, served from `dev/`.
- **Steady 60 Hz frames.** A browser figure's frame interval within 2 ms of
  a whole number of 1/60 s steps now counts as exactly that many. Chrome's
  frame timestamps wander (15.2 ms, then 18.2 ms), and depending on where
  the step clock stood, a short frame ran no step and drew nothing and the
  next ran two: up to a fifth of frames skipped on a 60 Hz display. The time
  snapping takes or gives is added back once it reaches half a step, so a
  display a little off 60 Hz (55 Hz) still runs 60 steps a second.
- **`mousepath` in events files.** `{ "frame", "type": "mousepath",
  "points": [[x, y], …], "frames" }` is one `mousemove` a frame along the
  points at an even speed, so a hover or a drag is one line instead of
  sixty. The moves between its ends do not force a captured frame.
- **Pictures size themselves.** `v.picture` without `width` and `height`
  takes the box around everything its drawing paints: strokes, brush marks
  (scatter, bristle spread and wobble), blur, glow and shadow. `place` puts
  the body's (0, 0) at (x, y), so draw a tree around its base and place it
  there. `Picture` gains `x` and `y`, its box's left and top. In such a body
  `v.width`, `v.height`, `v.background` and `keepInside` are errors. Giving
  only one of `width` and `height` is an error. A size never clipped and
  still does not. The off-canvas check's boxes now hold a stamp brush's
  scatter and a brush tip under a scale that squashes one axis (they could
  miss both), and a corner-free stroke (a line, an ellipse) no longer pads
  by a miter.
- **Soft noise.** A `noise` voice takes `color` (`white`, `pink`, `brown`)
  and `attack` seconds (less than `duration`), which swells it in and lets
  it fall away over the rest of its duration: wind and leaves. Without them it sounds as before.
- **Smaller messages.** A `draw` that returns a component's `Drawing` (which
  may be `undefined`) gets a type-check line saying to return a list. A
  faint-mark warning for a mark drawn in a picture body names the picture
  version (`faint mark (line in picture "wood-oak-2" [3])`).
- **`place(…, { tint })`.** A color the placed picture's colors move
  toward, by the color's alpha, keeping the picture's alpha. It is applied
  as the kept image is laid down (a per-draw value in the draw shader), so
  far trees can take haze from one picture with no new version or layer.
  Inside a lit group the tint colors the picture, not its materials.
- **Perceptual colors.** Every color reads `oklch()`, `oklab()` and
  `color-mix(in oklab | oklch | srgb, …)`, parsed by dapple itself so
  both runtimes agree (a 2D context refused them headless and would read
  them back unparsed in a browser). `none` reads as 0. `color-mix` mixes
  its colors as given and fits the result. A color outside sRGB keeps its
  lightness and hue and loses chroma. A bad color's error gives an
  `oklch()` example.
- **What new picture versions cost.** BRUSHES.md ("Animation and pictures")
  says a new version is recorded and drawn again at every scale it is placed
  at. `--timing` adds a line per captured frame listing new versions and
  picture tiles by key, with milliseconds; in a browser, the figure's
  `surface.pictureCosts()` gives the same since its last call. The hint
  for a picture drawn again every frame names new versions when the key got
  one in each frame of the run (a growing picture placed at two depths),
  instead of blaming its scale.
- **Breaking: `mouseleave`.** `Msg` gains `{ type: "mouseleave" }`: the
  pointer left the canvas (the browser's `pointerleave` of the primary
  pointer, after the `mouseup` of a press that slid off; a lifted finger).
  An events file sends `{ "frame": N, "type": "mouseleave" }`. A switch on
  `msg.type` needs the case. In a browser, a figure written before it that
  returns nothing for it keeps its model; a headless run stays strict.
- **Headless runs of picture-heavy scenes are about 9× faster.** Testing
  mode compared every kept picture version in every frame, and kept a stack
  for each node it drew again. Now a kept version is compared in the frame
  that made it, the next two frames, and then when asked for 30 or more
  frames after its last comparison; a re-record keeps no call sites (a new
  version first made inside one keeps them). A 60-frame run of a 55-tree scene went from 90 s to
  10 s with the same pixels. A run that takes longer than 3 seconds prints
  `frame N/M, S s` to stderr every 3 seconds.
- **Breaking: one set of examples; the gallery is gone.** `src/gallery/`
  (agent-exercise records, model comparisons, run histories) is deleted;
  `git show 6fff6140c:dapple/src/gallery/<entry>/sketch-tea.ts` finds an
  entry. Its three renderer fixtures (the walker, the Hallway, the
  chemistry page) moved unchanged to `test/gpu/<name>/`. `src/examples/`
  holds thirteen small examples, each one sketch and one events file, each
  showing one thing the docs link to: `bounce`, `orbit`, `scale`,
  `answer-box`, `sound`, `lamps`, `pendulum`, `paint`, `brushes`,
  `paint-mixing`, `looks`, `effects`, `night-room` (README "Examples").
  New: `lamps`, `pendulum`, `paint`, and `looks` (replacing `still-life`
  and `washed-shapes`). Retired: `alien-reference`, `brushes-sampler`,
  `fjord`. The dev demo's controlled figure is now `brushes`.
- **Breaking: `examples:check` replaces `gallery:check`** (`cli examples
  check`, `checkExamples`). It runs every example from its events file,
  whose last frame must hold a snapshot, twice, and fails on a type or lint
  error, a `warn:` or `error:` transcript line, a scripted input that reads
  `(unhandled)`, or bytes that differ. The whole set runs in about 9
  seconds (the gallery check took 10–11 minutes).
- **The playground page is tracked.** `build:playground` writes
  `dev/dapple-examples.html`, every example in one page.

- **Text runs.** `v.text`, `textBounds` and `textWidth` (on `v` and `u`)
  take a list of runs, `string | { text, sub?, sup?, style? }`, for
  formulas and exponents: `["H", { text: "2", sub: true }, "O"]`. Sub and
  sup draw at 0.7 × size, moved 0.22 × size down or 0.38 × size up. One
  line with one box, baseline and fill; a newline, `wrap: true` or an
  unknown key throws.
- **Names and hits.** `name` on any drawing (styles, text, `at`, `group`,
  `place`, `row`, `column`). Mouse messages carry `target` and `targets`,
  the named drawings under the pointer in the last frame drawn, innermost
  first; unnamed drawings do not block. An events file can aim with
  `"target": "pan-left"`. Transcripts print `on X in Y`, `--scene` outlines
  print names, and `onEvent` mouse entries carry `targets`.
- **Layout: `v.bounds`, `v.row`, `v.column`.** `v.bounds(drawing)` gives any
  drawing's layout box `{ x, y, w, h, baseline }` (shape geometry plus half
  the stroke, text's `textBounds`, a placement's declared size) and does not
  count as returning it. `v.row` and `v.column` place their children by
  those boxes, `gap` apart, with `v.text`'s `align`/`valign` names; a row
  can line children up on their text baselines. Each returns one node.
- **Quieter checks; a voice budget** (gaps a game sketch found). The
  faint-mark check leaves out group and placement `opacity`, so a fade does
  not warn. The picture churn warning waits 30 frames for versions to come
  back, so poses that change every frame stay quiet. A new voice is dropped
  when 4 of the same sound or 16 in all started in the last 15 frames. A
  negative radius says to clamp with `Math.max(0, …)`.
- **Breaking: `draw` returns its drawing.** Each drawing call on `v` returns a
  node and draws nothing by itself; `draw` returns a node, a list (nested
  lists flatten; `null`, `undefined` and `false` are skipped) or `null`
  (`RootDrawing`). Scopes take their children as a list: `at(options,
  children)`, `group(options, children)`, `clip(shape, children)`,
  `mask(maskArt, children)`. A body function throws `RemovedCallError`, and so
  does a `draw` that returns `undefined`. A child that is a number, a string,
  `true` or another object is refused at the call. A node belongs to the frame
  that made it. Headless runs warn, with the line, for a node made and not
  returned. `log`, `snapshot`, `cursor` and `control` stay statements.
  `toCanvas(point, scopes)` takes the `at` options it is inside. `v.text`
  returns a node; measure with `textBounds`. Every gallery sketch and example
  was converted by script with byte-identical renders.
- **Breaking: paper is a scope.** `v.paper(settings, children)` sets the paper
  for the brushes and effects in its children only; it no longer leaks out of
  `at` or `clip`. A group's wash and paper effects use the paper around the
  group. A picture takes its own `paper` option, never the paper where it is
  placed.
- **Breaking: one renderer, WebGPU.** The scene renderer replaces the Canvas2D
  painter: the browser's WebGPU, and Dawn (`webgpu`) headless. A headless run
  needs a GPU adapter (`NoGpuAdapterError` otherwise); a browser without
  WebGPU reports `NoWebGpuError`. `attachSketch` opens the device
  asynchronously: `AttachedSketch.ready` resolves when frame 0 is on screen,
  and failures reach `onError` once. `Painter`, `Ctx2D`, `tracePath`,
  `tracePolygon`, `resolveGradient` and the `./scene-browser` export are gone;
  a sketch's `renderer` export is ignored.
- **Breaking: removed calls.** `v.ctx`, `v.cache`, `v.sprite`, `v.image` and
  `v.paperTexture` throw `RemovedCallError` naming the replacement: pictures
  (`v.picture(options, body)`, `v.place(picture, x, y)`) for `cache`, `sprite`
  and `image`; `effects: { paper }` for `paperTexture`; the View's calls,
  `at({ matrix })` or `v.pixels` for `ctx`.
- **Pictures.** `v.picture({ key, width, height, deps?, paper? }, body)`
  records a drawing once per version (key, size, paper and the values of
  `deps`) and `v.place` puts it anywhere, any number of times. `v.pixels`
  makes a fixed-resolution image from RGBA bytes. Headless runs re-record each
  picture every frame and warn when the body reads something not in `deps`.
- **New calls and options.** Lighting: `group({ lighting })`, `v.light`,
  `style.material` (`bevel`, `relief`, `shine`, `emissive`, `castsShadow`,
  `receivesShadow`). Effects: `wash`, `hatching`, `paper`, and `style.effects`
  on one shape. `at` takes `skew` and `matrix`; strokes take `cap` and `join`;
  groups take `name` and `clip`. `v.noise(x, y?, z?)`. `run --scene` writes
  each frame's drawing as an outline; `run --ratio` sets the pixel density.
- **Type-checked runs.** `cli run` and `gallery:check` type-check each sketch,
  its imports and its exports against the TEA contract before rendering;
  `--no-typecheck` skips it. `checkSketchTypes` is exported from `./headless`.
  The style's `cap` and `join` values are no longer checked at run time.
- **Changed behavior** (draft section 12):
  - Effect lengths follow their group's transform: a group drawn at half
    scale blurs half as far, and a shadow's offset turns with it.
  - `keepInside` inside a picture keeps text inside the picture's box.
  - Pictures keep what spills past their box; sprites cut it.
  - `effects.paper` darkens color only where the group drew; `paperTexture`
    painted over everything drawn so far.
  - `control`, `cursor`, `log` and `snapshot` are errors inside a picture
    body.
  - Brushed drawings changed texture once: a mark's seed hashes its own
    geometry, not device pixels.
  - `blend: "normal"` on a brushed stroke means normal (a `marker` stops
    multiplying).
  - Headless control stand-ins draw above the scene.
  - Pictures replay under a non-uniform scale, so brush tips stay round; a
    scaled sprite stretched its pixels.
  - `pixels` makes a fixed-resolution image; `v.ctx` drew at device
    resolution.
  - `smudge` or `wet` with `effects` is an error.

- **Brushes expand on the GPU; `perfect-freehand` removed.** A compute pass
  lays every brush kind's dabs, ink capsules, bristle strips and smear dabs;
  the CPU only prepares each stroke. Ink is a union of capsules with
  perfect-freehand's width for the pressure, so the dependency is gone.

- **Text params.** `{ type: "text", default, placeholder?, multiline?,
  maxLength? }`: a native text box (a textarea with `multiline`) in the panel
  or over the canvas with `v.control`. Every edit, empty included, arrives as
  a `param` msg. Links, `bbx figure run --params` and events files set it like
  any other param; `maxLength` is checked at every door. A figure card's
  `string` param maps to `text` or `select`.

- **Text measurement in `update`.** `u.textWidth` and `u.textBounds` measure
  without drawing and give exactly what `v.text` then draws (at no `v.at`
  transform). One cached throw-away context per painter does all text
  measuring; a web font that loads clears the cache.

- **Breaking: round shapes take radii.** `v.circle(x, y, radius)`,
  `v.ellipse(x, y, rx, ry)` and `v.ellipseGradient(x, y, rx, ry, stops)`, as
  `v.arc` and `v.radialGradient` already did (Canvas2D and SVG do the same).
  An old call draws twice as big: halve the size arguments. Every call in this
  repo was rewritten by script, with renders byte-identical.

- **Color variation, smudge and wet paint.** Stamp and bristle brushes take
  `hueJitter` (degrees) and `lightJitter` (0..1): each dab or bristle gets its
  own nearby shade, seeded by the mark. A new brush kind, `smear`, with
  presets `smudge` (drags the paint under it) and `wet` (lays down its color
  mixed with what it crosses); fields `strength` and `color`. Wet paint picks
  up from the drawing as it was before the stroke. `PainterCore` now takes its
  canvas as a `surface: Layer` (was `ctx`). `@napi-rs/canvas` 1.0.2 → 1.1.0:
  1.0.2 lost a layer that had been read as an image while its context had an
  open `save()`; 1.1.0 also writes `ctx.font` without `normal`.

- **Instruments and recorded sounds.** Two voice kinds. `note` plays a named
  note (`"C4"`, `"F#5"`) on a synthesized `marimba`, `bell`, `kalimba`,
  `epiano` or `pad`, scaled so its peak is `gain`. `sample` plays a recorded
  sound by name (`ding`, `chime`, `click`, `knock`, `step-grass`, … 34 names
  from Kenney's CC0 packs), with `variant` and `rate`. `u.scaleNote(step)`
  maps a count to pentatonic notes. TEA.md "Sound" (now docs/sound-voices.md) says which sound to use
  for which event. `renderVoice` and `mix` take `{ sampleRate, library }`.
  In a browser the recorded sounds load as a separate chunk (about 700 KB)
  only for a sketch with `sound`; `pnpm sounds:build` rebuilds them from
  `sounds/kenney/`.

- **Lighter on phones.** In a browser, `draw` runs only when the model is a
  new object or a param changed, so a still figure costs almost nothing. A
  figure sleeps while scrolled off screen (frames stop, sound stops) and
  resumes where it was. Canvases draw at most 2× pixel density (was 3×).
  `Runtime` gains `suspend`, `resume` and `invalidate` (a web font arriving
  or the canvas resizing redraws once); input always redraws once. Sound on
  iPhone: audio unlocks on a touch's end as well as its start and on a
  control's change, and plays through the silent switch where Safari allows.
  `<SketchFigure>` now passes the module's `sound` (it dropped it).

- **Touch.** Browser input uses pointer events: touch and pen work like the
  mouse, as the same `mousedown`/`mousemove`/`mouseup` messages. A drag on
  the canvas no longer scrolls the page; the pressing pointer is captured, so
  its release always arrives (also on a cancelled touch); a second finger is
  ignored while one is down. Before, touch got only a late tap.

- **Effects, masks, more blends, tween** (gaps found by reading klad's
  drawing format). `group` takes `effects`: `blur`, `glow`, `shadow`, and
  color adjustments (`hue`, `saturation`, `brightness`, `contrast`,
  `grayscale`, `sepia`, `invert`). `v.mask(maskBody, body)` is a soft,
  alpha-proportional mask. Blends add `"add"`, `"difference"`,
  `"exclusion"`, `"hue"`, `"saturation"`, `"color"`, `"luminosity"`; an
  unknown blend name is now an error (it used to draw as the previous blend).
  `v.tween`, `v.tweenPoint` and `v.ease` give eased keyframe values.

- **Figures: console log, narrow columns, `keepInside`, initial params.** A
  figure's log goes to the browser console (`[dapple] frame N: …`)
  instead of being dropped. `teaRun` takes `initialParams` (checked against
  the declaration; an unknown name or bad value is an error). Figures shrink to fit a narrow column (they overflowed at
  phone width). Text takes `keepInside: true`: placed as usual, then moved
  back inside the canvas when it would cross an edge. Repeated `(unhandled)`
  transcript lines fold into one count per input type.

- **Dashes, text measuring, and text warnings** (asked for by the round-2 d3
  comparison agents). A style takes `dash: [on, off, …]` for plain strokes.
  `v.textBounds(s, box, options)` returns the bounds `text` would draw,
  without drawing. Text takes `halo`, a color drawn around the letters. Runs
  warn when two different texts overlap in a frame, and headless runs warn
  when the font has no glyph for a character.

- **Sound.** An optional `sound(model, p)` export returns voices (`pluck`,
  `tone`, `noise`), each one sound with an id and a start frame. Headless
  runs write `sound.wav` and a waveform `sound.png`; browser figures play the
  same samples after the first click. See docs/sound-voices.md and the
  `guitar-strings` gallery entry.

- **Breaking: a style on every call; TEA is the only sketch form** (see
  [docs/draw-basics.md](./docs/draw-basics.md)). Each shape call takes a `Style` as its last
  argument: `{ fill, stroke, weight, brush, gesture, blend, erase }`, plain
  data kept in `const`s and spread to vary. A missing key means none (or
  weight 1, blend normal). A brush with changed fields is data too:
  `{ preset: "pencil", opacity: 0.6 }`. Removed: `fill`, `noFill`, `stroke`,
  `noStroke`, `strokeWeight`, `brush`, `noBrush`, `gesture`, `blendMode`,
  `erase`, `noErase`, `textSize`, `textAlign`, `textFont`, `textStyle`,
  `push`, `pop`, `translate`, `rotate`, `scale`, and `text(s, x, y)`.
  - `at({ translate, rotate, scale }, body)` scopes a transform. It has no
    layer, so `erase` inside it erases the canvas. `group` and `clip` are
    unchanged.
  - `roundRect(x, y, w, h, radius, style)` replaces `rect`'s radius argument.
    `curve(points, closed, style)` needs `closed`.
  - `text(s, {x, y, w?, h?}, options)` is the only text form. Defaults: size
    12, sans-serif, normal, fill black, align left, valign top. One line with
    no `w` draws at (x, y); `valign: "baseline"` puts its baseline on `y`.
    `textWidth(s, options)` measures with the same options.
  - `image(sprite, x, y, { opacity, blend, erase })` and
    `cache(key, body, { blend, erase })` take their paste style.
  - A bad style throws at the call (unknown key, negative weight, unknown
    brush). A call that can draw nothing (a line with no stroke, a shape with
    neither fill nor stroke) logs a line once.
  - The mutable tier (`setup`/`draw(s)`, the `Sketch` API, input handlers) is
    removed. A module that exports `setup` gets a loader error. The mutable
    examples and gallery entries are rewritten as TEA: `bounce-tea.ts`,
    `alien-reference-tea.ts`, `brushes-sampler-tea.ts`.
- **Brushes, gestures, paper, groups** (see [docs/brush-strokes.md](./docs/brush-strokes.md)).
  `brush(name, overrides?)` / `noBrush()` turn every stroked shape into a
  brushed mark; presets `ink`, `marker`, `pencil`, `chalk`, `airbrush`,
  `wash`, `bristle`. `gesture({ pressure, wobble, seed })` sets pressure
  envelopes and hand wobble. `paper({ scale, contrast, seed })` sets the
  canvas's grain. `group({ opacity, blend }, body)`, `blendMode()`,
  `erase()`/`noErase()`. Width comes from `strokeWeight`. Mark randomness is
  per mark (adding a mark never changes another); `--seed` does not affect it.
  Fills stay flat. Adds the `perfect-freehand` dependency (ink outlines).
- **Curves.** `curve(points, closed?)` draws a Catmull-Rom curve through the
  points; `curvePath(points, closed?)` returns its path commands for `clip` or
  `path`. Open curves mirror their end points (no pinch on 3-point curves).
- **`ctx` follows groups.** `s.ctx` / `v.ctx` is the context drawing lands on
  now: inside a `group`, the group's layer. `clip` and `group` unwind any
  unmatched `push()` from their body, even when it throws.
- **Zoomed crops.** `run --zoom x,y,w,h[@scale]` (repeatable) writes an
  enlarged, nearest-pixel crop beside every captured frame and lists it in the
  transcript. `cli zoom <frame.png> <x,y,w,h[@scale]>...` crops an existing
  frame.
- **Sketch lint relaxed** for `src/examples/` and `src/gallery/`: `max-params`,
  default params, function and file length, `1.0` literals, plain `Error`, and
  `reverse()` are allowed there.
- **Mark seed from points only.** A mark's randomness no longer depends on its
  brush, gesture or width, so tuning those keeps the same wobble.
- **Shape helpers and texture** (round-2 asks). `tube(points, { width,
  profile })` returns a limb outline around a smooth centerline;
  `offset(points, distance)` grows or shrinks a closed outline;
  `clip([shapes…], body)` clips to a union; `ellipseGradient(x, y, w, h,
  stops)` fills an ellipse; `paperTexture(amount)` shows the paper across the
  page. A mark too faint to see adds a transcript warning. Bristles wander
  sideways so long strokes do not stripe.
- **Text, shapes and labels from the educational round.** `textWidth(text)`
  measures text in the current size/font/style; `rect(x, y, w, h, radius)`
  rounds corners; params take `label` and `hint`, shown by the generated
  controls (DOM and React); `--timing` names its worst frame; `--outline`
  label tags are see-through.
- **Sharp on high-density screens.** Browser figures and the playground back
  the canvas with `size × devicePixelRatio` pixels (capped at 3) and draw in
  logical units under a base scale; the Painter takes a `pixelRatio` and sizes
  layers, sprites and the paper texture to match. Headless output (ratio 1) is
  unchanged byte for byte.
- **Hover reaches browser sketches.** The browser figure and playground sent
  `mousemove` only while a button was held, so hover cues worked headless but
  not in a browser; every move is now sent.
- **Text in a box.** `text(s, {x, y, w?, h?}, {align, valign, wrap, fit,
  lineHeight, size, font, style, fill})` wraps at word breaks to `w`, aligns
  inside the box (or about the point when `w`/`h` are absent), shrinks to fit
  with `fit`, and returns the bounds drawn. Style keys apply to that call only,
  so they never leak into later text. `text(s, x, y)` is unchanged and also
  returns bounds.
- **Inputs over the canvas.** `v.control(name, box)` places a param's native
  input inside the drawing (DOM figures); headless renders draw a stand-in with
  the value. `panel: false` on a param keeps it out of the side panel. The
  balance-reaction gallery entry now types coefficients inside the equation.
- **Typed number fields.** A number param with `control: "field"` shows as a
  number box in browser figures (DOM and React); only valid, in-range values
  (whole numbers for `step: 1`) are sent.
- **Erase and gradient marks under transforms.** @napi-rs/canvas 1.0.2 limits
  destination-out and source-in fills under a transform to the quadrant past
  the translation origin, so erasing a translated or rotated shape cleared only
  part of it. Erasing under a transform now draws via a layer composited under
  identity, and gradient-colored marks paint the gradient on a second layer.
  The Painter's primitives move to `engine.ts` over a `PainterCore` (`core.ts`).
- **Checkpoints.** `DAPPLE_CHECKPOINTS=<dir>` saves every `run` (sources,
  events, frames, transcript, `--note`); `cli checkpoints <dir>` builds a page
  that steps through them.
- **Development aids** (busy-town round asks). `run --outline` outlines placed
  sprites (with keys), clip regions and `debugBox(label, x, y, w, h)` boxes;
  `run --timing` adds per-frame draw/update times to the transcript. Faint-mark
  warnings name the sprite or cache they came from; `gesture({ faint: true })`
  silences one. `textFont`/`textStyle`; `cursor(kind)` for browser figures;
  `u.record(keys, value)`; `DeepReadonly` keeps tuples.
- **TEA sketches may import sibling `./<name>-tea.js` helpers** (the TEA lint
  applies to them by name). The animation round's sketches were forced into
  single 1,200–1,500-line files.
- **Sprites.** `sprite({ key, width, height }, body)` paints once in local
  coordinates; `image(sprite, x, y, opacity?)` places it under the current
  transform, so painted things can move, rock and flip cheaply.
- **Faster frames.** Brush marks reuse one offscreen canvas and groups reuse
  pooled layers, instead of a new canvas per mark or group; the faint-mark
  pixel read-back runs headless only. Headless output is byte-identical; the
  animated brush pages went from 39 to 58 fps together in Chrome.
- **`cache(key, body)`** draws a static part once and pastes it on later
  frames, so painted scenes can animate.
- **Review fixes.** `clip([shapes…])` now erases and blends like a single
  clip; `pop()` cannot escape a single clip; tube ends are round; brushed
  `arc` follows Canvas2D's sweep; a `path` starting with `line` has no segment
  from the origin; thick bristle marks are not cropped and very short ones
  paint; short tubes work; duplicate pressure keyframes hold the last value on
  both sides; `cli diff` reads erased pixels as lighter and clears old crops.
- **`cli diff`** (experimental): changed-pixel highlight (darker/lighter),
  per-region before/after crops, side by side, and stats. TEA sketches there no longer need the
  `max-params` disable comment.
- **`SketchUsageError` moved to core** (`src/core/errors.ts`); the headless
  errors module re-exports it.

- **Claude plugin removed.** `claude-plugin/` and the `sync:claude-skill`
  script are gone, and the generated `.claude/skills/dapple-sketch/` copy
  with them. The authoring loop, gallery flow, and audit norms now live in
  `dapple/AGENTS.md`, which Claude Code loads when working here.
- **Engagement verdicts — scripted inputs report whether anything engaged.**
  Every scripted *interaction* event (mouse/key/trigger — not `tick`, `param`,
  or `snapshot`) now carries a verdict on its transcript line:
  `**[frame 30]** mousedown (297,288) → select-planet`. Three states:
  a **name** (TEA `u.handled(name)` / mutable `s.handled(name)`, callable
  multiple times, names join with `, `); **Δmodel** (TEA only — `update`
  returned a new model reference, the free reference-equality signal); or
  **(unhandled)** (nothing engaged — e.g. a click that missed a moving target,
  previously invisible in the transcript). The mutable tier's middle verdict is
  a bare `handled` (a handler export fired but didn't name). `param` keeps its
  own `param: name → value` line (definitionally applied, no separate verdict).
  New capability: `handled(name)` on `Util` (TEA) and `Sketch` (mutable); new
  `input` transcript entry kind. The browser runtime streams the same signal on
  `onEvent` entries as structured `handled?: readonly string[]` / `changed?:
  boolean` fields (the on-disk events log stays the clean `TeaScriptEvent`
  shape); the new `EmittedEvent` type is exported from `./browser`.
- **Figure hardening (review fixes).**
  - `<SketchFigure>` keys the creation effect on the module's stable
    sub-references (`init`/`update`/`draw`/`params`), not the wrapper object — so
    an inline `module={{…}}` literal built from module-scope functions no longer
    resets the sketch (frame 0, reseed) on every parent re-render.
  - A throwing `update`/`draw` no longer recurs uncaught every animation frame:
    the loop is caught, stopped (pending rAF cancelled), and the error surfaced
    exactly once via a new optional `onError(e)` on `RuntimeDeps`/`attachSketch`/
    `mountSketch` (default `console.error`). `<SketchFigure>` renders a small
    inline `.dapple-error` box.
  - `<SketchFigure>` no longer runs a full-log `JSON.stringify` on every input:
    the recorded-events JSON is computed only while the recorder panel is open
    (via `recorderJson`), keeping the per-event cost O(1) when it is closed.
  - Initial-param overrides are now finiteness-checked and clamped: a non-finite
    number (NaN/±Infinity) warns and falls back to the default; an out-of-range
    number is clamped into the declared `[min, max]` (with a warning).
  - Param validation has one definition (`param-validate.ts`) enforced at one
    point per path: `attachSketch` for initial overrides (so `mountSketch` and
    `<SketchFigure>` validate identically), `Runtime.setParam` for every live
    change (widget edits, controlled host dispatch, scripted events).
- **`./browser` subpath — React-free `mountSketch`.** New `browser/mount.ts` (moved to `dapple/src/browser/mount.ts`)
  exports `mountSketch(mount, opts) => teardown`, an imperative wrapper over the
  browser TEA runtime + declaration-generated controls (shared
  `controls-model.ts`), with no React dependency. Opts: `module`, `seed?`,
  `autoplay?`, `panel?`, `transport?`, `initialParams?` (validated against the
  module's param declaration — unknown keys or type mismatches warn and fall
  back to the declared default), `onParamsChange?`, `onEvent?`. Control styles
  ship as an importable stylesheet (`@ianb/dapple/browser/figure.css`)
  — no runtime `<style>` injection, so a strict host CSP can't blank them.
  `<SketchFigure>` delegates to it (one browser implementation); the
  dependency-isolation test extends to prove `./browser` pulls in neither React
  nor the native canvas backend.
- **First host integration: beebox figure runtime.** A TEA sketch module
  may also default-export a host figure factory
  (`(cl, { mount, figure }) => cl.mountSketch(...)`); the headless CLI ignores
  the default export (TEA detection keys on the named `update`). beebox
  adds `dapple` as a fourth `figure` runtime that lazy-imports `./browser`
  and mounts the sketch through this factory. See docs/embed-html.md.

## 0.1.0

First release as a workspace library (was `sandbox/dapple`).

- **Library-ified.** Moved `sandbox/dapple/` → top-level `dapple/`;
  renamed the package `dapple` → `@ianb/dapple` (private, version
  0.1.0). Added an EXPERIMENTAL banner to the README.
- **Subpath exports for dependency isolation.** `src/` is split into `core/`
  (the TEA contract types, params, `Msg`, the context-generic `Painter`, drawing
  data types, seeded PRNG, and input-event types — zero heavy deps) and
  `headless/` (the `@napi-rs/canvas` runner, both tier loops, event parsers,
  recorder, transcript, CLI). Exports:
  - `.` → `core` — importable in a bare Node process without resolving
    `@napi-rs/canvas` (verified by `test/self-reference.test.ts` (moved to `dapple/test/exports/core.test.ts`)).
  - `./headless` → the headless runner.
  - `./eslint` → the TEA ESLint plugin.
- **Sketches import the package name.** Examples and experiments switched from
  `../src/tea.js` / `../src/sketch.js` relative imports to
  `@ianb/dapple`; the `tea/no-restricted-imports` discipline now
  allows exactly that specifier.
- **ESLint plugin is a real plugin.** `tea-lint.mjs` → `src/eslint/index.mjs`
  (stays `.mjs`; no build step): named rule exports plus a `configs.recommended`
  flat-config block bundling the four `tea/*` rules and the framework
  `no-restricted-imports` restriction. Type-aware
  `switch-exhaustiveness-check` stays a documented, consumer-wired part of the
  discipline (it needs TypeScript project info). The package's own
  `eslint.config.mjs` self-hosts through the `./eslint` export.
- **React figure component (`./react`).** `<SketchFigure module=… />` mounts the
  browser TEA runner (runtime + generated controls) as a React component —
  mounting + prop plumbing + lifecycle only; the runtime/view/controls stay the
  single browser implementation, imported, not forked. `react` is an **optional
  peer dependency** (`peerDependenciesMeta.optional`); the dependency-isolation
  test extends to prove importing `.` or `./eslint` resolves neither `react` nor
  the native canvas backend. Props: `seed`, `autoplay`, `showControls`,
  `showRecorder`, `height`/`scale`, plus the initializable/watchable/persistable
  surface — `initialParams` (uncontrolled), `params` + `onParamsChange`
  (controlled; host-injected changes dispatch through the normal `param` msg
  path), and `onEvent` (streams the recorder-format `{frame, type, …}` entries).
  SSR-safe: no `window`/`document`/canvas at module scope or during render — the
  runner starts in an effect and the server renders a placeholder div
  (`useSyncExternalStore`); verified with `react-dom/server` in
  `test/react-ssr.test.tsx`. Persistence is host composition (documented with a
  `localStorage` example). The declaration→control mapping is now shared
  (`browser/controls-model.ts` (moved to `dapple/src/browser/controls-model.ts`)) between the DOM panel and the React panel rather
  than duplicated. Demo: `dev-demo/` builds the tracked, self-contained
  `dev/dapple.html` (two figures) via `pnpm run build:dev-demo`.
- **Scripted snapshot event.** Events files (both tiers) accept
  `{ "frame", "type": "snapshot", "label"? }` — forces a capture of that frame
  without dispatching to a handler or perturbing state; the label flows to the
  transcript frame heading. The scriptable twin of `snapshot(label?)`.
- **Gallery corpus.** `experiments/` retired; its six sketches (orbit toy,
  particle fountain ×2 models, clock, pelican-on-a-bicycle, fjord-with-tides)
  moved into `gallery/<slug>/` with the schema from `gallery/README.md` (moved to `dapple/src/gallery/README.md`)
  (`task.md`, `sketch.ts`/`sketch-tea.ts`, `events.json`, `meta.yaml`,
  `runs.jsonl`) and their real metadata (model, cycles, harness-commit, audit,
  self-report) recovered from the design issue's experiment records. New
  `cli gallery check` (`pnpm run gallery:check`) renders every exercise twice
  into a scratch temp dir, asserts byte-identical determinism, and lints it —
  read-only, nothing written under `gallery/`.

- **Claude plugin (`claude-plugin/`).** Standard Claude Code plugin layout —
  `claude-plugin/.claude-plugin/plugin.json` (names the plugin `dapple`)
  plus `skills/dapple-sketch/SKILL.md`. The skill triggers on visual/
  interactive sketch work ("I need to see what this draws", build/test a figure,
  visualize, script input events, add a gallery exercise) and is reference-dense
  rather than self-contained: it points at `README.md`, `TEA.md`, and
  `gallery/README.md` (moved to `dapple/src/gallery/README.md`) by path instead of duplicating them, and states the loop
  (write → `cli run` → Read transcript + frames), events-as-tests (incl. the
  snapshot entry), the determinism levers, the gallery add/re-exercise flow, and
  the verify-by-frames / stranger-test audit norms. Wired into the repo's
  `.claude/skills/` by **copy**, not symlink (the harness reads real files, and
  the doc-graph walker's `readdirSync`/`isDirectory` scan skips symlinked dirs) —
  `pnpm run sync:claude-skill` regenerates the copy from the canonical
  `claude-plugin/` source, which carries a source-of-truth banner.
- **Docs sweep.** Root `CLAUDE.md` monorepo layout gained a `dapple/` line;
  `LIBRARY-PLAN.md` tracks 1–4 marked shipped with per-section status headers
  (open questions left intact); the design issue
  (`issues/closed/exploration/2026-07-13-canvas-tight-loop-agent-programming.md`) gained
  a "Library-ified (2026-07-14)" section stating the new home, with the older
  dated experiment logs and their `sandbox/dapple/...` paths preserved as
  history.

### Decisions recorded

- **No always-on rule shipped with the Claude plugin.** The plan floated a short
  always-on rule file alongside the skill; deferred as unearned — start
  skill-only and let exercise experience decide whether a rule is warranted.
- **`core` re-exports the mutable-tier `Sketch` type only.** A mutable sketch
  names `Sketch` from the single `@ianb/dapple` specifier its lint
  discipline allows. `Sketch` is a headless, `@napi-rs`-backed class, so `core`
  re-exports it **type-only** — fully erased at runtime, so importing `.` still
  never loads the headless module or the native backend.
