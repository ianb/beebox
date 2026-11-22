// The image module declarations for box code (canvas-loop's
// src/exports/images.d.ts, kept equal by test/exports.canvas-loop-images.test.ts):
// a figure's `import photo from "./photo.png"` is the file's bytes. Shipped
// beside tsconfig.base.json, which names it, so a box's own tsc has it in a
// linked checkout and a packed install alike. Lower- and upper-case
// extensions are both declared; mixed case is not an image import.
declare module "*.png" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.webp" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.avif" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.jpg" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.jpeg" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.PNG" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.WEBP" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.AVIF" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.JPG" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "*.JPEG" {
  const bytes: Uint8Array;
  export default bytes;
}
