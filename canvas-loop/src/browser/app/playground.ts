// The playground page: a tab bar over the bundled sketches, a live canvas driven
// by the browser Runtime, an auto-generated param panel, and a record panel that
// serialises every interaction to the headless events-file format. All wiring
// goes through the Runtime's input methods, so hand interaction and scripted
// replay converge on one representation.
import { attachSketch } from "../mount.js";
import { logicalSizeOf, sizeCanvas } from "../canvas-dom.js";
import type { AttachedSketch } from "../mount.js";
import type { CanvasSize, ControlBox } from "../../core/tea.js";
import { buildControls, ControlOverlay } from "../controls.js";
import { REGISTRY } from "./registry.js";
import type { RegistryEntry } from "../sketch-types.js";
import type { Runtime, RuntimeLog } from "../runtime/engine.js";

const DEFAULT_CANVAS: CanvasSize = { width: 400, height: 300 };
const MAX_LOG_LINES = 200;

interface Session {
  attached: AttachedSketch;
  canvas: HTMLCanvasElement;
  /** The inputs `v.control` places over the canvas. */
  overlay: ControlOverlay;
  /** Params placed over the canvas: the panel leaves them out. */
  placed: ReadonlySet<string>;
}

class Playground {
  #root: HTMLElement;
  #tabs: HTMLElement;
  #canvasWrap: HTMLElement;
  #controlsHost: HTMLElement;
  #frameReadout: HTMLElement;
  #pauseBtn: HTMLButtonElement;
  #seedInput: HTMLInputElement;
  #scaleBtn: HTMLButtonElement;
  #logHost: HTMLElement;
  #eventsArea: HTMLTextAreaElement;
  #eventsSummary: HTMLElement;
  #scale = 1;
  #logLines: string[] = [];
  #session: Session | undefined;
  #entry: RegistryEntry;

  constructor(root: HTMLElement) {
    this.#root = root;
    const first = REGISTRY[0];
    if (first === undefined) throw new PlaygroundError({ detail: "registry is empty" });
    this.#entry = first;
    this.#tabs = el("nav", "tabs");
    this.#canvasWrap = el("div", "canvas-wrap");
    this.#controlsHost = el("div", "controls-host");
    this.#frameReadout = el("span", "frame-readout");
    this.#pauseBtn = button("Pause", "ctl-btn");
    this.#scaleBtn = button("1x", "ctl-btn");
    this.#seedInput = document.createElement("input");
    this.#logHost = el("pre", "log");
    this.#eventsArea = document.createElement("textarea");
    this.#eventsSummary = document.createElement("summary");
    this.#build();
    this.#select(this.#entry);
  }

  // ── page scaffold ────────────────────────────────────────────────
  #build(): void {
    const header = el("header", "topbar");
    const title = el("h1", "title");
    title.textContent = "canvas-loop playground";
    for (const entry of REGISTRY) {
      const tab = button(entry.label, "tab");
      tab.dataset["id"] = entry.id;
      tab.addEventListener("click", () => this.#select(entry));
      this.#tabs.append(tab);
    }
    header.append(title, this.#tabs);

    const canvasCol = el("div", "canvas-col");
    canvasCol.append(this.#canvasWrap, this.#buildToolbar());

    const side = el("aside", "side");
    side.append(this.#buildControlsPanel(), this.#buildRecordPanel(), this.#buildLogPanel());

    const stage = el("main", "stage");
    stage.append(canvasCol, side);
    this.#root.append(header, stage);
  }

  #buildToolbar(): HTMLElement {
    const bar = el("div", "toolbar");
    this.#seedInput.type = "number";
    this.#seedInput.className = "seed-input";
    this.#seedInput.value = "42";
    const restart = button("Restart", "ctl-btn");
    restart.addEventListener("click", () => this.#restart());
    this.#pauseBtn.addEventListener("click", () => this.#togglePause());
    this.#scaleBtn.addEventListener("click", () => this.#toggleScale());
    bar.append(this.#frameReadout, this.#pauseBtn, restart, labeled("seed", this.#seedInput), labeled("view", this.#scaleBtn));
    return bar;
  }

  #buildControlsPanel(): HTMLElement {
    const panel = el("section", "panel");
    const h = el("h2", "panel-title");
    h.textContent = "Parameters";
    panel.append(h, this.#controlsHost);
    return panel;
  }

  #buildRecordPanel(): HTMLElement {
    const panel = el("section", "panel");
    const h = el("h2", "panel-title");
    h.textContent = "Record";
    const copy = button("Copy events JSON", "ctl-btn wide");
    copy.addEventListener("click", () => this.#copyEvents());
    const details = document.createElement("details");
    this.#eventsSummary.textContent = "Recorded events (0)";
    this.#eventsArea.className = "events-area";
    this.#eventsArea.readOnly = true;
    this.#eventsArea.rows = 10;
    this.#eventsArea.addEventListener("focus", () => this.#refreshEvents());
    details.append(this.#eventsSummary, this.#eventsArea);
    details.addEventListener("toggle", () => this.#refreshEvents());
    panel.append(h, copy, details);
    return panel;
  }

  #buildLogPanel(): HTMLElement {
    const panel = el("section", "panel");
    const h = el("h2", "panel-title");
    h.textContent = "Transcript";
    panel.append(h, this.#logHost);
    return panel;
  }

  // ── sketch selection ─────────────────────────────────────────────
  #select(entry: RegistryEntry): void {
    this.#session?.attached.teardown();
    this.#session?.overlay.remove();
    this.#entry = entry;
    this.#logLines = [];
    this.#logHost.textContent = "";
    const size = entry.module.canvas ?? DEFAULT_CANVAS;
    const canvas = document.createElement("canvas");
    sizeCanvas(canvas, size);
    canvas.className = "sketch-canvas";
    // The stage is as wide as the canvas, so the inputs `v.control` places position against it.
    const stage = el("div", "cl-stage");
    stage.append(canvas);
    this.#canvasWrap.replaceChildren(stage);
    // The last sketch's controls go at once; this one's appear when its device is ready.
    this.#controlsHost.replaceChildren();
    this.#applyScale(canvas);
    // The first draw runs before `ready`: the latest placements are kept and synced once the runtime exists.
    let placements: ReadonlyMap<string, ControlBox> = new Map();
    const overlay = new ControlOverlay({
      stage,
      size,
      decl: entry.module.params ?? {},
      // An edit is a user gesture: it may unlock sound, as the panel's does.
      handlers: {
        onParam: (name, value) => {
          attached.runtime?.enableSound();
          attached.runtime?.setParam(name, value);
        },
        onTrigger: (name) => {
          attached.runtime?.enableSound();
          attached.runtime?.trigger(name);
        },
      },
      onShownChange: (names) => {
        session.placed = names;
        const runtime = attached.runtime;
        if (this.#session === session && runtime !== undefined) this.#renderControls(runtime);
      },
    });
    const attached = attachSketch(canvas, {
      module: entry.module,
      // The sketch the playground opens with is the page; one picked later engages when pressed.
      engage: this.#session === undefined ? "page" : "press",
      seed: this.#readSeed(),
      paused: false,
      costWarnings: true,
      onFrame: (frame) => this.#onFrame(frame),
      onLog: (line) => this.#onLog(line),
      onError: (error) => this.#onLog({ frame: 0, message: `error: ${error instanceof Error ? error.message : String(error)}` }),
      onPlace: (placed) => {
        placements = placed;
        const runtime = attached.runtime;
        if (runtime !== undefined) overlay.sync(placed, runtime.paramValues());
      },
    });
    const session: Session = { attached, canvas, overlay, placed: new Set() };
    this.#session = session;
    this.#pauseBtn.textContent = "Pause";
    this.#onFrame(0);
    this.#refreshEvents();
    this.#markActiveTab();
    void attached.ready.then((runtime) => {
      if (this.#session !== session) return;
      overlay.sync(placements, runtime.paramValues());
      this.#renderControls(runtime);
    });
  }

  #renderControls(runtime: Runtime): void {
    const panel = buildControls({
      decl: this.#entry.module.params ?? {},
      values: runtime.paramValues(),
      onParam: (name, value) => {
        runtime.enableSound();
        runtime.setParam(name, value);
      },
      onTrigger: (name) => {
        runtime.enableSound();
        runtime.trigger(name);
      },
      ...(this.#session === undefined ? {} : { exclude: this.#session.placed }),
    });
    this.#controlsHost.replaceChildren(panel);
  }

  #markActiveTab(): void {
    for (const tab of this.#tabs.children) {
      if (tab instanceof HTMLElement) tab.classList.toggle("active", tab.dataset["id"] === this.#entry.id);
    }
  }

  /** The current sketch's runtime, once its device opened. */
  #runtime(): Runtime | undefined {
    return this.#session?.attached.runtime;
  }

  // ── toolbar actions ──────────────────────────────────────────────
  #restart(): void {
    this.#logLines = [];
    this.#logHost.textContent = "";
    this.#runtime()?.restart(this.#readSeed());
    this.#refreshEvents();
  }

  #togglePause(): void {
    const runtime = this.#runtime();
    if (runtime === undefined) return;
    runtime.setPaused(!runtime.paused);
    this.#pauseBtn.textContent = runtime.paused ? "Resume" : "Pause";
  }

  #toggleScale(): void {
    this.#scale = this.#scale === 1 ? 2 : 1;
    this.#scaleBtn.textContent = `${this.#scale}x`;
    if (this.#session !== undefined) this.#applyScale(this.#session.canvas);
  }

  #applyScale(canvas: HTMLCanvasElement): void {
    const size = logicalSizeOf(canvas);
    canvas.style.width = `${size.width * this.#scale}px`;
    canvas.style.height = `${size.height * this.#scale}px`;
  }

  #readSeed(): number {
    const value = Number(this.#seedInput.value);
    return Number.isFinite(value) ? Math.trunc(value) : 42;
  }

  // ── record + transcript ──────────────────────────────────────────
  #copyEvents(): void {
    this.#refreshEvents();
    const text = this.#runtime()?.eventsJSON() ?? "[]";
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- lib.dom types Navigator.clipboard as always present; insecure contexts and older browsers genuinely omit it at runtime.
    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(text).catch(() => {
        // Clipboard may be blocked (permissions/insecure context); the textarea
        // still shows the JSON, so a copy failure needs no surfacing.
      });
    }
    this.#eventsArea.select();
  }

  #refreshEvents(): void {
    const runtime = this.#runtime();
    if (runtime === undefined) return;
    this.#eventsArea.value = runtime.eventsJSON();
    this.#eventsSummary.textContent = `Recorded events (${runtime.eventCount()})`;
  }

  #onFrame(frame: number): void {
    this.#frameReadout.textContent = `frame ${frame}`;
    const runtime = this.#runtime();
    if (runtime !== undefined) this.#eventsSummary.textContent = `Recorded events (${runtime.eventCount()})`;
  }

  #onLog(line: RuntimeLog): void {
    this.#logLines.push(`[frame ${line.frame}] ${line.message}`);
    if (this.#logLines.length > MAX_LOG_LINES) this.#logLines = this.#logLines.slice(-MAX_LOG_LINES);
    this.#logHost.textContent = this.#logLines.join("\n");
    this.#logHost.scrollTop = this.#logHost.scrollHeight;
  }
}

class PlaygroundError extends Error {
  name = "PlaygroundError";
  constructor(options: { detail: string }) {
    super(`playground: ${options.detail}`);
  }
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function button(text: string, className: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.textContent = text;
  return b;
}

function labeled(name: string, control: HTMLElement): HTMLElement {
  const wrap = el("label", "toolbar-field");
  const caption = document.createElement("span");
  caption.textContent = name;
  wrap.append(caption, control);
  return wrap;
}

function mount(): void {
  const root = document.getElementById("app") ?? document.body;
  const container = el("div", "playground");
  root.append(container);
  const app = new Playground(container);
  void app;
}

mount();
