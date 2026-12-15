// Runnable starter sketches for figure cards — one complete, working `entry`
// module per runtime, scaffolded into the attach scope by the figure template
// (`attach/figure.ts` with its inputs file and manifest for dapple,
// `attach/sketch.ts` otherwise). Split from figure.ts to keep the schema file
// under the line cap.
import { FIGURE_ENTRY_FILE, type FigureRuntimeType } from "../../schemas/figure.js";

/**
 * Runnable starter sketches per runtime. Each one is a complete, working
 * `entry` module: it default-exports `(lib, { mount, figure }) => teardown`
 * and cleans up on teardown. The p5/three/d3 starters size themselves from
 * the mount container (a `ResizeObserver`-driven fit, not a `size` param —
 * see the schema instructions' "Fit the container" guidance) so they render
 * correctly at any embed width, phone included. Scaffolded into the attach
 * scope (`FIGURE_ENTRY_FILE`) by the figure template so a freshly created figure renders
 * immediately and is ready to edit.
 */
const FIGURE_STARTERS: Record<FigureRuntimeType, string> = {
  p5js: `// p5.js figure. The harness provides p5 as \`lib\` (do not import it) and a
// mount element. Size from the container, not a fixed pixel width, so the
// figure fits at phone width too.
export default function (p5, { mount, figure }) {
  const width = () => Math.min(mount.clientWidth || 360, 640);
  // A reader who asked for reduced motion gets one still frame.
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let angle = 0;
  const instance = new p5((p) => {
    p.setup = () => {
      p.createCanvas(width(), width());
      if (still) p.noLoop();
    };
    p.draw = () => {
      // Derive ALL layout from p.width / p.height, not captured constants —
      // resizeCanvas below changes them without re-running setup.
      p.background(28);
      p.translate(p.width / 2, p.height / 2);
      p.rotate(angle);
      angle += 0.02;
      p.noStroke();
      p.fill(120, 200, 255);
      p.rectMode(p.CENTER);
      p.rect(0, 0, p.width * 0.4, p.height * 0.4);
    };
  }, mount);
  // The width-compare guard breaks the observer feedback loop (resizeCanvas
  // changes the mount's height, which would otherwise refire the observer).
  const ro = new ResizeObserver(() => {
    if (instance.width !== width()) instance.resizeCanvas(width(), width());
  });
  ro.observe(mount);
  return () => {
    ro.disconnect();
    instance.remove();
  };
}
`,
  three: `// three.js figure. The harness provides the three namespace as \`lib\`; mount a
// WebGL canvas into \`mount\` and return a teardown that cancels the animation
// frame and disposes GPU resources. Size from the container so the figure
// fits at phone width too.
export default function (THREE, { mount, figure }) {
  const width = () => Math.min(mount.clientWidth || 360, 640);
  // A reader who asked for reduced motion gets one still frame.
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
  camera.position.z = 2.5;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  mount.appendChild(renderer.domElement);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshNormalMaterial();
  const cube = new THREE.Mesh(geometry, material);
  scene.add(cube);

  // Track the logical width ourselves: renderer.domElement.width is physical
  // pixels, which diverges from the logical size under setPixelRatio.
  let canvasW = 0;
  function resize(): void {
    canvasW = width();
    renderer.setSize(canvasW, canvasW);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  resize();

  let raf = 0;
  const loop = () => {
    cube.rotation.x += 0.01;
    cube.rotation.y += 0.013;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  if (!still) loop();

  const ro = new ResizeObserver(() => {
    if (canvasW !== width()) resize();
  });
  ro.observe(mount);

  return () => {
    ro.disconnect();
    cancelAnimationFrame(raf);
    geometry.dispose();
    material.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
`,
  d3: `// D3 figure. The harness provides the d3 namespace as \`lib\`; append an <svg>
// with a viewBox so it scales to the container — no resize handling needed,
// since d3.pointer() maps events into the viewBox's own coordinate system.
// Keep the internal width modest and text >= 12px: viewBox scaling shrinks
// text and strokes uniformly, so labels must stay legible even scaled down
// to phone width.
export default function (d3, { mount, figure }) {
  const W = 600;
  const H = 400;
  const data = [4, 8, 15, 16, 23, 42];

  const svg = d3
    .select(mount)
    .append("svg")
    .attr("viewBox", \`0 0 \${W} \${H}\`)
    .style("width", "100%")
    .style("height", "auto");

  const x = d3
    .scaleBand()
    .domain(data.map((_, i) => String(i)))
    .range([0, W])
    .padding(0.1);
  const y = d3
    .scaleLinear()
    .domain([0, d3.max(data) ?? 0])
    .range([H, 0]);

  svg
    .selectAll("rect")
    .data(data)
    .join("rect")
    .attr("x", (_, i) => x(String(i)) ?? 0)
    .attr("y", (d) => y(d))
    .attr("width", x.bandwidth())
    .attr("height", (d) => H - y(d))
    .attr("fill", "#4ea3ff");

  return () => {
    svg.remove();
  };
}
`,
  "dapple": `// A dapple figure. Its directory holds this entry, inputs.json (the scripted
// inputs \`bbx figure run <card>\` replays) and dapple.json (the manifest;
// \`bbx figure run <card> --manifest\` rewrites its generated fields). Check it
// with \`bbx figure run <card>\` (card-figure.md, "Checking a dapple figure");
// the drawing API is in dapple.md. Import dapple TYPES only; the browser API
// arrives as the factory's \`dapple\` argument.
import type { AcceptsDecl, DeepReadonly, DrawTools, Msg, ParamValues, RootDrawing, UpdateTools, Wake } from "@ianb/dapple";

export const size = { width: 400, height: 300 };

// A push (the Push button, or a press on the dot) sets the dot circling; it
// slows to rest, and the figure sleeps until the next push. With reduced
// motion a push moves the dot a quarter turn at once and nothing animates.
export const accepts = {
  time: "request",
  pointer: ["down"],
  motion: true,
  params: {
    speed: { type: "number", min: 1, max: 10, default: 4, label: "Push strength" },
    "show-ring": { type: "boolean", default: true },
    tone: { type: "select", options: ["sky", "ember", "moss"], default: "sky" },
    spin: { type: "button", label: "Push" },
  },
} as const satisfies AcceptsDecl;

const TONES: Record<string, string> = { sky: "#7dd3fc", ember: "#fb923c", moss: "#86efac" };
/** Degrees per tick the dot loses each tick. */
const FRICTION = 0.1;

export type Model = { angle: number; speed: number };

export function init(): Model {
  return { angle: 0, speed: 0 };
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  switch (msg.type) {
    case "tick":
      return { angle: (model.angle + model.speed) % 360, speed: Math.max(0, model.speed - FRICTION) };
    case "pointer":
      if (msg.target !== "dot") return model;
      u.handled("push");
      return pushed(model, u);
    case "button":
      return pushed(model, u);
  }
}

function pushed(model: DeepReadonly<Model>, u: UpdateTools<typeof accepts>): Model {
  if (u.reducedMotion) return { angle: (model.angle + 90) % 360, speed: 0 };
  return { ...model, speed: model.speed + u.params.speed };
}

// Awake while the dot moves; asleep at rest.
export function wake(model: DeepReadonly<Model>): Wake {
  return model.speed > 0 ? "next" : "never";
}

export function draw(d: DrawTools<typeof accepts>, model: DeepReadonly<Model>, p: ParamValues<typeof accepts.params>): RootDrawing {
  const cx = d.width / 2;
  const cy = d.height / 2;
  const orbit = 90;
  const radians = (model.angle * Math.PI) / 180;
  // draw returns its drawing. Each call takes its style; nothing carries over between calls.
  return [
    d.background("#0b0e17"),
    p["show-ring"] && d.circle(cx, cy, orbit, { stroke: "#334155" }),
    d.circle(cx + orbit * Math.cos(radians), cy + orbit * Math.sin(radians), 12, { fill: TONES[p.tone] ?? "#7dd3fc", name: "dot" }),
  ];
}

export default (dapple, { mount, figure }) => dapple.mountFigure(mount, { initialParams: figure.params });
`,
};

/** The runnable starter sketch source for a runtime (for the \`entry\` file). */
export function figureStarterSketch(runtime: FigureRuntimeType): string {
  return FIGURE_STARTERS[runtime];
}

/**
 * The dapple starter's \`inputs.json\`: a push by the button and one by a press
 * on the dot, each param changed, and a snapshot after each step and at rest.
 */
const DAPPLE_STARTER_INPUTS = [
  { tick: 0, type: "snapshot", label: "at rest" },
  { tick: 1, type: "button", name: "spin" },
  { tick: 20, type: "snapshot", label: "pushed by the button" },
  { tick: 21, type: "param", name: "tone", value: "ember" },
  { tick: 22, type: "param", name: "show-ring", value: false },
  { tick: 23, type: "param", name: "speed", value: 8 },
  { tick: 24, type: "mousedown", target: "dot" },
  { tick: 40, type: "snapshot", label: "pushed by a press, ember, no ring" },
  { tick: 200, type: "snapshot", label: "at rest again" },
];

/**
 * The dapple starter's generated manifest fields, as \`bbx figure run <card> --manifest\`
 * writes them for the starter entry (the starter test runs it and fails on a stale one).
 */
const DAPPLE_STARTER_FACTS = {
  inputVersion: 1,
  accepts: {
    time: "request",
    pointer: ["down"],
    params: {
      speed: { type: "number", min: 1, max: 10, default: 4, label: "Push strength" },
      "show-ring": { type: "boolean", default: true },
      tone: { type: "select", options: ["sky", "ember", "moss"], default: "sky" },
      spin: { type: "button", label: "Push" },
    },
    motion: true,
  },
  size: { width: 400, height: 300 },
  images: [],
  sound: false,
  summary: false,
};

/** The starter's files for a runtime, relative to the card's attach scope: the entry, and for dapple its inputs file and manifest. */
export function figureStarterFiles(input: { runtime: FigureRuntimeType; title?: string }): Array<{ relPath: string; content: string }> {
  const entry = { relPath: FIGURE_ENTRY_FILE[input.runtime], content: FIGURE_STARTERS[input.runtime] };
  if (input.runtime !== "dapple") return [entry];
  const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
  const title = input.title === undefined || input.title.trim() === "" ? "Orbiting dot" : input.title;
  return [entry, { relPath: "inputs.json", content: json(DAPPLE_STARTER_INPUTS) }, { relPath: "dapple.json", content: json({ title, ...DAPPLE_STARTER_FACTS }) }];
}
