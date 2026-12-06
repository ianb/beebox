/**
 * Binary file detection by extension.
 *
 * Used by FileView (to skip fetching the body as text) and by the plaintext
 * renderer (to opt out). Files matching this list are handled by either a
 * specialized renderer (image, pdf, etc.) or the generic binary download
 * renderer in `renderers/binary.tsx`.
 */

import { ASSET_EXTENSIONS } from "../../../lib/asset-extensions.js";

/** Binary types the asset list does not hold. They still must not open as text. */
const NON_ASSET_BINARY_EXTS = [
  "svg",
  "ico",
  "rtf",
  "mobi",
  "bz2",
  "exe",
  "dmg",
  "iso",
  "so",
  "dylib",
];

/**
 * Every asset extension is binary here, including `frozen` page snapshots,
 * which are too large to show as text. Derived, so an extension added to
 * {@link ASSET_EXTENSIONS} is never shown as text.
 */
const BINARY_EXTS = new Set<string>(
  [...ASSET_EXTENSIONS, ...NON_ASSET_BINARY_EXTS].map((ext) => `.${ext}`),
);

/**
 * Images an `<img>` shows in every supported browser. A subset of
 * {@link BINARY_EXTS}; `heic`, `heif`, `tif` and `tiff` are binary but left
 * out, because Chrome and Firefox do not render them.
 */
const IMAGE_EXTS = new Set<string>([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".bmp",
  ".svg",
  ".ico",
]);

/**
 * Whether a file name has an image extension. Takes a name as stored, so `?`
 * and `#` are literal filename characters (`photo#1.png` is an image); callers
 * that hold a URL strip its query and hash first.
 */
export function isImageFileName(name: string): boolean {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  return IMAGE_EXTS.has(name.slice(dot).toLowerCase());
}

/**
 * Whether a path or ref names an image. Strips any ?query / #hash first, so a
 * cache-busted image (`photo.png?v=1`) is still an image, not an embed.
 */
export function isImagePath(path: string): boolean {
  const [clean = ""] = path.split(/[#?]/, 1);
  return isImageFileName(clean);
}

export function pathExt(path: string): string {
  const base = path.split("/").pop();
  if (!base) return "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot).toLowerCase();
}

export function isBinaryPath(path: string): boolean {
  return BINARY_EXTS.has(pathExt(path));
}
