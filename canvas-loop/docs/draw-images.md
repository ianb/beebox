# Images
<!-- Produced from canvas-loop/facts/draw-images.yaml at threshold topic; edit the base, not this file. -->

Covers `import photo from "./photo.png"`, `export const images = { photo }`, `v.image(name)`.

## Drawing an image file

A sketch draws a PNG, WebP, AVIF or JPEG file that sits beside it: a photo
background, a sprite, a texture. The import is the file's bytes; the runtime decodes each
declared image once, before `init`, and `v.image(name)` hands it back as a
`Picture`.

```ts
import photo from "./photo.png";

export const images = { photo };

export function draw(v: View): RootDrawing {
  const pic = v.image("photo");
  // Fit the canvas width, keeping its shape.
  const s = v.width / pic.width;
  return [v.at({ scale: s }, [v.place(pic, 0, 0)])];
}
```

- **Import** a file beside the sketch: `import photo from "./photo.png"`
  (a `Uint8Array`; `.webp`, `.avif`, `.jpg` and `.jpeg` alike, in lower
  or upper case, so a camera's `IMG_1.JPG` works; mixed case such as
  `.Jpg` does not). In a Bee Box figure, a file elsewhere in the box works
  too: `import photo from "@/files/photo.png"`. Nothing is fetched at run
  time.
- **Declare** each image in `export const images = { name: bytes }`. Only
  declared images can be drawn; `v.image` with another name is an error
  that lists the declared names. A Bee Box figure lists `images` in the
  module it hands to `mountSketch`, beside `init`, `update` and `draw`.
- **Draw** with `v.place(v.image(name), x, y, options?)`, like any picture:
  its `width` and `height` are the file's pixels, `at` scales and rotates
  it (scaled up, it blurs), and `opacity`, `tint` and `blend` apply.
  Call `v.image` in each `draw`; the decoded image is kept for the run.
- **Decoding.** Pixels are converted to sRGB (a file with no colour
  profile is taken as sRGB) with straight alpha, as `v.pixels` gives them.
  The browser and headless runs decode with different libraries, so a
  colour can differ by a level or two between them; each run is the same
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
  has no alpha. Baseline and progressive, grey or colour, 8-bit JPEGs are
  drawn; refused before `init`: arithmetic coding, 12-bit samples,
  lossless and hierarchical JPEGs (not every browser decodes them), CMYK
  (the two runtimes convert it differently), a deferred height, two EXIF
  segments or one after the image data starts, more than one EXIF
  orientation or one in the Exif sub-IFD, and a file cut short (no end
  marker). A file whose image data
  is damaged but whole is not detected: both runtimes draw the same wrong
  pixels, or grey for rows that are missing.
- **Limits**, checked before anything decodes: each file at most 4 MB;
  a sketch's declared files at most 4 MB in all; at most 2048 px a side;
  at most 32 MiB of decoded pixels in all (width × height × 4 bytes per
  image). A file that is missing, too large or outside the sketch's
  directory (a box figure: outside the box) fails the build naming the
  import; one that is over a limit or does not decode fails before `init`
  naming the image.
- **Editing** only the image file, with no code change, needs the figure
  reloaded to show the new pixels.

Example: [`images`](../src/examples/images-tea.ts) — a badge drawn at several sizes, faded, tinted and spun.
