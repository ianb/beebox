/**
 * A URL path that names a built static file (script, style, image, font,
 * source map, WebAssembly, model). The box scope lets these through its auth check; the root
 * answers 404 for an unmatched one instead of the app's index page.
 */
export const STATIC_FILE_PATH = /\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|map|wasm|onnx)$/i;
