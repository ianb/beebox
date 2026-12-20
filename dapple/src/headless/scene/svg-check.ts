// Verify a moment without opening a GPU. Use the same fold, image decoder,
// hit testing, text measurement and SVG lowering as an ordinary replay.
import { runSize } from "../tea-runtime/start-params.js";
import { node2d, openTextMeasurer } from "../../device/open.js";
import { colorsFrom } from "../../scene/colors.js";
import { SceneRecorder } from "../../scene/recorder/view.js";
import { lowerScene } from "../../svg/lower.js";
import { serializeSvg } from "../../svg/serialize.js";
import { encodePng } from "../recorder/capture.js";
import { TickRecorder } from "../recorder/tick-recorder.js";
import { TeaRunner } from "../tea-runtime/fold.js";
import { guardParams, startParams } from "../tea-runtime/guards.js";
import { validateRun, type TeaRunOptions } from "../tea-runtime/run-options.js";
import type { PixelsVersion } from "../../scene/nodes.js";
import { CliError } from "../errors.js";
import { HtmlBoxes } from "./html-boxes.js";

export async function checkSvgMoment(options: TeaRunOptions) {
  return (await lowerMoment(options)).unsupportedKinds;
}

export async function renderSvg(options: TeaRunOptions, initialOnly?: boolean) {
  const svg = await lowerMoment(options, initialOnly);
  return { text: serializeSvg(svg.root), unsupported: svg.unsupported, unsupportedKinds: svg.unsupportedKinds };
}

// A manifest check can discard the tree without serializing a large document.
async function lowerMoment(options: TeaRunOptions, initialOnly?: boolean) {
  validateRun(options);
  const { module, seed, outDir } = options;
  const { width, height } = runSize(options);
  const size = { width, height };
  const state = { params: guardParams(module.params, startParams(module.params, options.initialParams ?? {})) };
  const text = await openTextMeasurer();
  const colors = colorsFrom(await node2d());
  const images = new Map<string, PixelsVersion>();
  const rec = new SceneRecorder(size, { text, colors, images, seed, params: { decl: module.params, values: () => state.params } });
  const html = new HtmlBoxes({ ...size, images: new Set(Object.keys(module.images ?? {})) });
  const where = { transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pixelRatio: 1, canvas: size };
  let last: ReturnType<typeof rec.record> | undefined;
  const recorder = new TickRecorder({ outDir, ticks: options.ticks ?? 0, untimed: module.accepts?.time === "none", every: options.every, ratio: 1 });
  const result = await new TeaRunner(options, { state, images, recorder, surface: {
    adapter: undefined,
    text: {
      width: (content, opts) => text.width(content, opts),
      bounds: (...[content, box, opts]) => text.place(content, { box, options: opts ?? {}, where }).bounds,
    },
    draw(paint) { last = rec.record(paint); },
    hitScene: () => last?.scene, htmlNodes: () => last?.html ?? [], readMarkdown: source => html.read(source),
    sameDrawing: () => [], prepare: async () => {}, measure: async () => [], finish() {}, close() { rec.forgetSymbols(); },
    capture: () => Promise.resolve(undefined),
  } }).run(initialOnly);
  const errors = [...result.errors, ...result.errorLines];
  if (!last || errors.length > 0) throw new CliError({ detail: errors.join("\n") || "no drawing" });
  const frame = last;
  const overlay = new SceneRecorder(size, { text, colors });
  const boxes = frame.html.length > 0 ? overlay.record(d => html.draw(d, frame.html).drawing).scene.children : [];
  const scene = { ...frame.scene, children: [...frame.scene.children, ...frame.standIns, ...boxes] };
  return lowerScene(scene, { metadata: options.svgMetadata, colors, png: v => `data:image/png;base64,${encodePng({ width: v.width, height: v.height, data: new Uint8ClampedArray(v.data.buffer, v.data.byteOffset, v.data.byteLength) }).toString("base64")}` });
}
