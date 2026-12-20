// The examples bundled into the playground, in the order README.md lists them.
// Each is imported as a namespace (init/update/draw/accepts/size) and adapted
// to PlaygroundModule across the one variance boundary between a figure's
// `DeepReadonly<Model>` signatures and the runtime's opaque-model contract —
// the browser analog of the CLI's tea-load. Figure modules are imported
// UNCHANGED. test/browser/app/registry.test.ts holds it to src/examples/.
import bounceManifest from "../../examples/bounce/dapple.json" with { type: "json" };
import * as bounce from "../../examples/bounce/figure.js";
import orbitManifest from "../../examples/orbit/dapple.json" with { type: "json" };
import * as orbit from "../../examples/orbit/figure.js";
import scaleManifest from "../../examples/scale/dapple.json" with { type: "json" };
import * as scale from "../../examples/scale/figure.js";
import answerBoxManifest from "../../examples/answer-box/dapple.json" with { type: "json" };
import * as answerBox from "../../examples/answer-box/figure.js";
import soundManifest from "../../examples/sound/dapple.json" with { type: "json" };
import * as sound from "../../examples/sound/figure.js";
import calloutsManifest from "../../examples/callouts/dapple.json" with { type: "json" };
import * as callouts from "../../examples/callouts/figure.js";
import pinwheelManifest from "../../examples/pinwheel/dapple.json" with { type: "json" };
import * as pinwheel from "../../examples/pinwheel/figure.js";
import lampsManifest from "../../examples/lamps/dapple.json" with { type: "json" };
import * as lamps from "../../examples/lamps/figure.js";
import creatureManifest from "../../examples/creature/dapple.json" with { type: "json" };
import * as creature from "../../examples/creature/figure.js";
import motionManifest from "../../examples/motion/dapple.json" with { type: "json" };
import * as motion from "../../examples/motion/figure.js";
import pendulumManifest from "../../examples/pendulum/dapple.json" with { type: "json" };
import * as pendulum from "../../examples/pendulum/figure.js";
import paintManifest from "../../examples/paint/dapple.json" with { type: "json" };
import * as paint from "../../examples/paint/figure.js";
import brushesManifest from "../../examples/brushes/dapple.json" with { type: "json" };
import * as brushes from "../../examples/brushes/figure.js";
import brushSamplesManifest from "../../examples/brush-samples/dapple.json" with { type: "json" };
import * as brushSamples from "../../examples/brush-samples/figure.js";
import paintMixingManifest from "../../examples/paint-mixing/dapple.json" with { type: "json" };
import * as paintMixing from "../../examples/paint-mixing/figure.js";
import looksManifest from "../../examples/looks/dapple.json" with { type: "json" };
import * as looks from "../../examples/looks/figure.js";
import effectsManifest from "../../examples/effects/dapple.json" with { type: "json" };
import * as effects from "../../examples/effects/figure.js";
import shaderManifest from "../../examples/shader/dapple.json" with { type: "json" };
import * as shader from "../../examples/shader/figure.js";
import nightRoomManifest from "../../examples/night-room/dapple.json" with { type: "json" };
import * as nightRoom from "../../examples/night-room/figure.js";
import imagesManifest from "../../examples/images/dapple.json" with { type: "json" };
import * as images from "../../examples/images/figure.js";
import panZoomManifest from "../../examples/pan-zoom/dapple.json" with { type: "json" };
import * as panZoom from "../../examples/pan-zoom/figure.js";
import regionsManifest from "../../examples/regions/dapple.json" with { type: "json" };
import * as regions from "../../examples/regions/figure.js";
import townMapManifest from "../../examples/town-map/dapple.json" with { type: "json" };
import * as townMap from "../../examples/town-map/figure.js";
import type { RegistryEntry } from "../sketch-types.js";
import { asPlaygroundModule } from "../sketch-types.js";

export const REGISTRY: readonly RegistryEntry[] = [
  { id: "bounce", label: "Bounce", manifest: bounceManifest, module: asPlaygroundModule(bounce) },
  { id: "orbit", label: "Orbit", manifest: orbitManifest, module: asPlaygroundModule(orbit) },
  { id: "scale", label: "Scale", manifest: scaleManifest, module: asPlaygroundModule(scale) },
  { id: "answer-box", label: "Answer box", manifest: answerBoxManifest, module: asPlaygroundModule(answerBox) },
  { id: "sound", label: "Sound", manifest: soundManifest, module: asPlaygroundModule(sound) },
  { id: "callouts", label: "Callouts", manifest: calloutsManifest, module: asPlaygroundModule(callouts) },
  { id: "pinwheel", label: "Pinwheel", manifest: pinwheelManifest, module: asPlaygroundModule(pinwheel) },
  { id: "lamps", label: "Lamps", manifest: lampsManifest, module: asPlaygroundModule(lamps) },
  { id: "motion", label: "Motion", manifest: motionManifest, module: asPlaygroundModule(motion) },
  { id: "creature", label: "Creatures", manifest: creatureManifest, module: asPlaygroundModule(creature) },
  { id: "pendulum", label: "Pendulum", manifest: pendulumManifest, module: asPlaygroundModule(pendulum) },
  { id: "paint", label: "Paint", manifest: paintManifest, module: asPlaygroundModule(paint) },
  { id: "brushes", label: "Brushes", manifest: brushesManifest, module: asPlaygroundModule(brushes) },
  { id: "brush-samples", label: "Brush samples", manifest: brushSamplesManifest, module: asPlaygroundModule(brushSamples) },
  { id: "paint-mixing", label: "Paint mixing", manifest: paintMixingManifest, module: asPlaygroundModule(paintMixing) },
  { id: "looks", label: "Looks", manifest: looksManifest, module: asPlaygroundModule(looks) },
  { id: "effects", label: "Effects", manifest: effectsManifest, module: asPlaygroundModule(effects) },
  { id: "shader", label: "Your own shader", manifest: shaderManifest, module: asPlaygroundModule(shader) },
  { id: "night-room", label: "Night room", manifest: nightRoomManifest, module: asPlaygroundModule(nightRoom) },
  { id: "images", label: "Images", manifest: imagesManifest, module: asPlaygroundModule(images) },
  { id: "pan-zoom", label: "Pan and zoom", manifest: panZoomManifest, module: asPlaygroundModule(panZoom) },
  { id: "regions", label: "Regions", manifest: regionsManifest, module: asPlaygroundModule(regions) },
  { id: "town-map", label: "Town map", manifest: townMapManifest, module: asPlaygroundModule(townMap) },
];
