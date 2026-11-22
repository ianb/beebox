// An image file a sketch imports is its bytes (TEA.md, "Images"): every
// canvas-loop resolver, and Bee Box's figure compiler, inlines the file.
// Shipped to boxes beside the other declarations (beebox's declarations
// build) and named in each checker's roots, so `import photo from
// "./photo.png"` type-checks wherever a sketch is checked.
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
