// An image file a sketch imports is its bytes (docs/draw-images.md): every
// canvas-loop resolver, and Bee Box's figure compiler, inlines the file.
// Shipped to boxes beside the other declarations (beebox's declarations
// build) and named in each checker's roots, so `import photo from
// "./photo.png"` type-checks wherever a sketch is checked. Each extension is
// declared in lower and in upper case (the resolvers take both; mixed case
// such as `.Jpg` is not an image import).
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
