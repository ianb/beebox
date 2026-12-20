import type { SoundtrackSpec } from "../core/soundtrack.js";
import { SketchMountError } from "../scene/errors.js";
import type { Runtime } from "./runtime/engine.js";
import type { MountFigureOptions } from "./mount.js";
import { buildTransport } from "./canvas-dom.js";

export function startsPaused(opts: MountFigureOptions, time: string | undefined): boolean {
  if (opts.manifest?.presentation?.soundtrack) {
    if (time !== "always") throw new SketchMountError({ detail: "a soundtrack requires accepts.time always" });
    // Start the clock only after a gesture or an explicit host request.
    return true;
  }
  return !(opts.autoplay ?? (opts.moment === undefined ? opts.manifest?.presentation?.autoplay ?? true : false));
}

interface Controls { container: HTMLElement; tickLabel: HTMLElement; renderPanel: () => void; runtime: Runtime }

export function setupTransport(opts: MountFigureOptions, controls: Controls): void {
  const { runtime, container } = controls;
  const spec = opts.manifest?.presentation?.soundtrack;
  if (spec) {
    const audio = new Audio();
    audio.preload = "metadata";
    audio.loop = spec.loop ?? false;
    audio.src = spec.src;
    runtime.bindSoundtrack(audio);
    if (opts.transport) addTrackControls(controls, { audio, spec });
    if (opts.autoplay === true) runtime.setPaused(false);
  } else if (opts.transport && runtime.accepts?.time !== "none") {
    container.append(buildTransport(controls));
  }
}

function addTrackControls(controls: Controls, track: { audio: HTMLAudioElement; spec: SoundtrackSpec }): void {
  const { runtime, container, tickLabel, renderPanel } = controls;
  const { audio, spec } = track;
  const scrub = document.createElement("input");
  scrub.type = "range";
  scrub.min = "0";
  scrub.setAttribute("aria-label", "Song position");
  scrub.oninput = () => { runtime.timeline.seek(scrub.valueAsNumber); renderPanel(); };
  const volume = document.createElement("input");
  volume.type = "range";
  volume.value = "100";
  volume.setAttribute("aria-label", "Volume");
  volume.oninput = () => { audio.volume = volume.valueAsNumber / 100; };
  const bar = buildTransport(controls);
  bar.classList.add("dapple-soundtrack");
  const level = document.createElement("label");
  level.append("Volume", volume);
  bar.append(scrub, level);
  const credit = document.createElement("small");
  credit.textContent = [spec.title, spec.artist, spec.credit].filter(Boolean).join(" · ");
  container.prepend(bar);
  container.append(credit);
  const update = (): void => {
    scrub.max = String(runtime.soundtrack?.durationTicks ?? 0);
    scrub.value = String(runtime.tick);
    const minutes = Math.floor(audio.currentTime / 60);
    const seconds = String(Math.floor(audio.currentTime % 60)).padStart(2, "0");
    tickLabel.textContent = runtime.soundtrack?.error || `${String(minutes)}:${seconds}`;
    const button = tickLabel.nextElementSibling;
    if (button) button.textContent = runtime.paused ? "Play" : "Pause";
  };
  audio.onloadedmetadata = audio.onpause = audio.onplay = audio.ontimeupdate = update;
  audio.addEventListener("error", update);
  update();
}
