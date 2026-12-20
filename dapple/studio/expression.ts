// A stroke is a message. It has no predefined relationship to a synth control.
export interface Point {
  ms: number;
  x: number;
  y: number;
  beat: number;
  pass: number;
}
export interface Pitch {
  ms: number;
  hz: number | null;
}
export interface Clip {
  id: string;
  seconds: number;
  contour: Pitch[];
}

export function sketch(points: Point[]) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 300 92");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "stroke");
  const shape = document.createElementNS(svg.namespaceURI, "polyline");
  shape.setAttribute("points", points.map((p) => [3 + p.x * 294, 89 - p.y * 86].join(",")).join(" "));
  svg.append(shape);
  return svg;
}

// A rough, monophonic contour for an agent to inspect. Keep gaps and the audio.
// Find the first sufficiently strong local minimum in a normalized difference curve.
export function pitchFrame(frame: Float32Array, rate: number) {
  const span = Math.floor(rate * 0.027);
  let energy = 0;
  for (let i = 0; i < span; i++) energy += frame[i] * frame[i];
  if (energy / span < 0.00012) return null;
  const max = Math.floor(rate / 73),
    min = Math.floor(rate / 980);
  let total = 0,
    prev = 1;
  for (let lag = 1; lag <= max; lag++) {
    let diff = 0;
    for (let j = 0; j < span; j++) diff += (frame[j + lag] - frame[j]) ** 2;
    total += diff;
    const value = total ? (diff * lag) / total : 1;
    if (lag > min && prev < 0.16 && value > prev) return Math.round((rate / (lag - 1)) * 10) / 10;
    prev = value;
  }
  return null;
}

export async function analyze(bytes: Blob) {
  const ctx = new OfflineAudioContext(1, 16000, 16000);
  const audio = await ctx.decodeAudioData(await bytes.arrayBuffer());
  const data = audio.getChannelData(0);
  const contour: Pitch[] = [];
  for (let i = 0; i + 680 <= data.length; i += 640) {
    contour.push({ ms: i / 16, hz: pitchFrame(data.subarray(i, i + 680), 16000) });
    if (i % 64000 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return { contour, seconds: audio.duration };
}
export function clipPreview(clip: Clip, source: string) {
  const div = document.createElement("div");
  const values = clip.contour.map((p) => (p.hz ? 12 * Math.log2(p.hz / 440) + 69 : null));
  const voiced = values.filter((v) => v !== null);
  if (voiced.length) {
    const min = Math.min(...voiced) - 1,
      max = Math.max(...voiced) + 1;
    const svg = sketch([]);
    svg.classList.add("contour");
    svg.replaceChildren();
    const path = document.createElementNS(svg.namespaceURI, "path");
    let drawing = false,
      d = "";
    values.forEach((n, i) => {
      if (n === null) {
        drawing = false;
        return;
      }
      d += (drawing ? "L" : "M") + (i * 300) / values.length + " " + ((max - n) * 92) / (max - min);
      drawing = true;
    });
    path.setAttribute("d", d);
    svg.append(path);
    svg.setAttribute("aria-label", "Approximate pitch over time");
    div.append(svg);
  }
  const audio = new Audio();
  audio.src = source;
  audio.preload = "none";
  audio.controls = true;
  div.append(audio);
  return div;
}
