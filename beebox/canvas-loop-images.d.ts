// The image module declarations for box code (canvas-loop's
// src/exports/images.d.ts, kept equal by test/exports.canvas-loop-images.test.ts):
// a figure's `import photo from "./photo.png"` is the file's bytes. Shipped
// beside tsconfig.base.json, which names it, so a box's own tsc has it in a
// linked checkout and a packed install alike.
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
