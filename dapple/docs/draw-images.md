[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Images
<!-- Produced from dapple/facts/draw-images.yaml at threshold topic; edit the base, not this file. -->

Covers `import photo from "./photo.png"`, `export const images = { photo }`, `d.image(name)`, `preserveAspectRatio`.

## Drawing an image file

A figure draws a PNG, WebP, AVIF or JPEG file that sits beside it: a photo
background, a sprite, a texture. The import is the file's bytes; the runtime decodes each
declared image once, before `init`, and `d.image(name)` hands it back as a
`DrawingSymbol`.

```ts
import photo from "./photo.png";

export const images = { photo };

export function draw(d: DrawTools): RootDrawing {
  const pic = d.image("photo");
  // Fit the canvas width, keeping its shape.
  const s = d.width / pic.width;
  return [d.group({ scale: s }, [d.use(pic, 0, 0)])];
}
```

- **Import** a file beside the figure: `import photo from "./photo.png"`
  (a `Uint8Array`; `.webp`, `.avif`, `.jpg` and `.jpeg` alike, in lower
  or upper case, so a camera's `IMG_1.JPG` works; mixed case such as
  `.Jpg` does not). In a Bee Box figure, a file elsewhere in the box works
  too: `import photo from "@/files/photo.png"`. Nothing is fetched at run
  time.
- **Declare** each image in `export const images = { name: bytes }`. Only
  declared images can be drawn; `d.image` with another name is an error
  that lists the declared names. A Bee Box figure lists `images` in the
  module it hands to `mountFigure`, beside `init`, `update` and `draw`.
- **Draw** with `d.use(d.image(name), x, y, options?)`, like any symbol:
  its `width` and `height` are the file's pixels, `d.group` scales and rotates
  it (scaled up, it blurs), and `opacity`, `tint` and `blend` apply.
  Call `d.image` in each `draw`; the decoded image is kept for the run.
- **Fit in a box** with `d.image("photo", { x: 10, y: 20, width: 80, height: 80, preserveAspectRatio: "xMidYMin slice" })`.
  This returns a drawing. Give the box a `name` for hits and optionally
  a `hitPad`. The top left defaults to (0, 0). A zero width or height
  draws nothing. Negative sizes are errors.
- The SVG default `"xMidYMid meet"` centers the whole image at the largest
  scale that fits. Blank margins miss the image. Use `slice` after the
  alignment to cover the box and crop the excess, including for hits.
  For the nine alignments combine `xMin`, `xMid` or `xMax` (left, center,
  right) with `YMin`, `YMid` or `YMax` (top, middle, bottom). For example,
  `"xMaxYMin"` means `"xMaxYMin meet"`. Use `"none"` to stretch the two
  axes independently.
- **Decoding.** Pixels are converted to sRGB (a file with no color
  profile is taken as sRGB) with straight alpha, as `d.pixels` gives them.
  The browser and headless runs decode with different libraries, so a
  color can differ by a level or two between them; each run is the same
  every time. An animated PNG or WebP draws its default image when
  present, otherwise the first frame; an animated AVIF (an image
  sequence) is refused before `init`, as its frames cannot be sized before
  decoding: use a still AVIF, a WebP or a PNG. An AVIF may carry an ICC
  profile, or state BT.709, BT.2020 or Display P3 primaries with the sRGB
  or BT.709 transfer, at any bit depth; an HDR AVIF (PQ or HLG transfer)
  is refused before `init`, since the headless decoder does not tone-map
  it as a browser does. An AVIF's rotation and mirroring (`irot`,
  `imir`) are applied in both runtimes, its size after turning. A PNG
  whose chunks, image data or scanline filters are corrupt is refused
  before `init` in both runtimes. A PNG or WebP with an EXIF orientation
  other than 1 is refused before `init` (one runtime turns it, the other
  does not): turn the pixels themselves and save it without one.
- **JPEG.** A JPEG is drawn turned by its EXIF orientation, in both
  runtimes, and its `width` and `height` are after turning (a photo
  taken upright is upright). An ICC profile is converted to sRGB. A JPEG
  has no alpha. Baseline and progressive, gray or color, 8-bit JPEGs are
  drawn; refused before `init`: arithmetic coding, 12-bit samples,
  lossless and hierarchical JPEGs (not every browser decodes them), CMYK
  (the two runtimes convert it differently), a deferred height, two EXIF
  segments or one after the image data starts, more than one EXIF
  orientation or one in the Exif sub-IFD, and a file cut short (no end
  marker). A file whose image data
  is damaged but whole is not detected: both runtimes draw the same wrong
  pixels, or gray for rows that are missing.
- **Limits**, checked before anything decodes: each file at most 4 MB;
  a figure's declared files at most 4 MB in all; at most 2048 px a side;
  at most 32 MiB of decoded pixels in all (width × height × 4 bytes per
  image). A file that is missing, too large or outside the figure's
  directory (a box figure: outside the box) fails the build naming the
  import; one that is over a limit or does not decode fails before `init`
  naming the image.
- **Editing** only the image file, with no code change, needs the figure
  reloaded to show the new pixels.

Example: [`images`](../src/examples/images/figure.ts) — a badge drawn at several sizes, faded, tinted and spun.
