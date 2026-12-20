import { chords, keys, noteName, stringAt, type Edition, type Part } from "./score.js";

export function $<T extends HTMLElement = HTMLButtonElement>(id: string) {
  return document.getElementById(id) as T;
}
export const input = (id: string) => $<HTMLInputElement>(id);
export const select = (id: string) => $<HTMLSelectElement>(id);
const paths: Record<string, string> = {
  play: '<path fill="currentColor" stroke="none" d="M5 3Q5 1 7 2L22 11Q23 12 22 13L7 22Q5 23 5 21Z"/>',
  pause: '<path stroke-width="5" d="M7 5v14M17 5v14"/>',
  restart: '<path fill="currentColor" d="M6 12l13-8v16z"/><path d="M4 4v16"/>',
  volume: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14"/>',
  muted: '<path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5"/>',
  loop: '<path d="M4 11V8q0-3 3-3h13l-3-3m3 3-3 3M20 13v3q0 3-3 3H4l3 3m-3-3 3-3"/>',
  lead: '<path d="M5 4v16M11 4v16M16 8l5 4-5 4z"/>',
  swap: '<path d="M3 7h17l-4-4m4 4-4 4M21 17H4l4 4m-4-4 4-4"/>',
  piano: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M8 4v16M16 4v16M7 5v8h2V5M15 5v8h2V5"/>',
  keyboard:
    '<rect x="1" y="5" width="22" height="14" rx="2"/><path d="M5 9h.1m4 0h.1m4 0h.1m4 0h.1M5 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15.5h8"/>',
  download: '<path d="M12 3v12l5-5m-5 5-5-5M4 15v5h16v-5"/>',
  flag: '<path d="M5 21V4q4-3 8-1t7 0v10q-3 2-7 0t-8 1"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-3 0h6"/>',
  tap: '<path d="M8 12V5a2 2 0 0 1 4 0v6-2q3-2 4 1 3-1 4 2v4l-3 6H9l-6-9q1-3 5 1zM4 7V5q0-3 3-4M16 5q0-3-2-4"/>',
  up: '<path d="M12 20V4l-7 7m7-7 7 7"/>',
  edit: '<path d="M14 5H5q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-7M9 15l1-4 10-10 3 3-10 10z"/>',
  wave: '<path stroke-width="2.6" d="M2 10v4m5-8v12m5-16v20m5-15v10m5-7v4"/>',
  close: '<path d="M5 5l14 14M19 5 5 19"/>',
};
export function icon(name: string) {
  return (
    '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" fill="none">' +
    paths[name] +
    "</svg>"
  );
}
export function setIcon(name: string, id: string, label: string) {
  $(id).innerHTML = icon(name);
  $(id).setAttribute("aria-label", label);
}
export function init() {
  document
    .querySelectorAll<HTMLElement>("[data-icon]")
    .forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon!)));
  for (const [i, c] of chords.entries()) {
    const b = document.createElement("button");
    b.innerHTML = "<small>" + (i + 1) + "</small>" + c[0];
    b.title = "Play bar " + (i + 1) + " · Drag across bars to loop";
    b.dataset.bar = String(i);
    $("barlabels").append(b);
  }
  for (let i = 0; i < 5; i++) {
    const b = document.createElement("button");
    b.style.setProperty("--gauge", 4 - i * 0.57 + "px");
    b.innerHTML = "<strong></strong><kbd>" + keys[i].toUpperCase() + "</kbd>";
    $("strings").append(b);
  }
  let wood = "";
  for (let i = -8; i <= 35; i++) {
    const y = i * 7;
    wood +=
      '<path d="M-10 ' +
      y +
      " C110 " +
      (y - 42) +
      " 260 " +
      (y + 32) +
      " 430 " +
      (y + 9) +
      " S650 " +
      (y - 32) +
      " 944 " +
      (y + 3) +
      '" stroke="#af7733" opacity=".21" fill="none"/>';
  }
  $("grain").innerHTML = wood;
}
let prev = -1;
export function labelStrings(beat: number) {
  const bar = Math.floor(beat / 4);
  if (bar === prev || bar < 0 || bar > 7) return;
  prev = bar;
  $("now").textContent = chords[bar][0];
  Array.from($("strings").children).forEach((b, i) => {
    const n = noteName(stringAt(beat, i));
    b.querySelector("strong")!.textContent = n;
    b.setAttribute("aria-label", "Play " + n + " (" + keys[i] + ")");
  });
}
export function ring(i: number) {
  const b = $("strings").children[i];
  b.classList.remove("ring");
  void b.getBoundingClientRect();
  b.classList.add("ring");
}
export function draw(edition: Edition, part: Part, from: number, to: number, bpm: number) {
  // Pitch paths connect the attacks of one string. Bass and drums share the beat axis.
  const hits = edition.hits;
  let s = "";
  for (let i = 0; i <= 32; i++) {
    s +=
      '<path d="M' +
      i * 30 +
      ' 1v156" stroke="#a6c6b7" opacity="' +
      (i % 4 === 0 ? 0.25 : 0.1) +
      '" stroke-dasharray="' +
      (i % 4 ? "2 5" : "none") +
      '"/>';
  }
  const x = (n: Edition["hits"][number]) => Math.min(958, (n.beat + (n.offset * bpm) / 60) * 30 + 5);
  for (let i = 0; i < 5; i++) {
    const ns = hits.filter((n) => n.part === "Strings" && n.lane === i).sort((a, b) => a.beat - b.beat);
    const y = (p: number) => 11 + (72 - p) * 3.42;
    const color = ["#bd8f59", "#d3a364", "#e4b876", "#f7cd8d", "#ffd988"][i];
    s += '<g opacity="' + (part === "Strings" ? 1 : 0.62) + '">';
    ns.forEach((n, j) => {
      const next = ns[j + 1];
      const x1 = Math.min(957, x(n)),
        y1 = y(n.pitch);
      const connected = next && next.beat - n.beat <= 4;
      const x2 = connected ? Math.min(957, x(next)) : Math.min(956, x1 + n.duration * 30);
      const y2 = connected ? y(next.pitch) : y1;
      const d = x2 - x1;
      const path =
        "M" +
        x1 +
        " " +
        y1 +
        " C" +
        (x1 + d * 0.47) +
        " " +
        y1 +
        " " +
        (x2 - d * 0.38) +
        " " +
        y2 +
        " " +
        x2 +
        " " +
        y2;
      s +=
        '<path d="' +
        path +
        '" fill="none" stroke="' +
        color +
        '" stroke-width="' +
        (i === 4 ? 2.7 : 1.65) +
        '" opacity="' +
        (i === 4 ? 1 : 0.78) +
        '"/>';
      s += '<circle cx="' + x1 + '" cy="' + y1 + '" r="' + (1.2 + n.velocity * 3.2) + '" fill="' + color + '"/>';
    });
    s += "</g>";
  }
  for (const n of hits) {
    if (n.part === "Bass") {
      const y = 120 - (n.pitch - 29) * 0.97;
      s +=
        '<rect x="' +
        x(n) +
        '" y="' +
        y +
        '" width="' +
        n.duration * 27 +
        '" height="' +
        (3 + 4 * n.velocity) +
        '" rx="3" fill="#73cbb8" opacity="' +
        (part === "Bass" ? 1 : 0.81) +
        '"/>';
    }
    if (n.part === "Drums") {
      s +=
        '<rect x="' +
        (x(n) - 1) +
        '" y="' +
        (149 - n.velocity * 16) +
        '" width="' +
        (n.lane === 2 ? 2.8 : 5) +
        '" height="' +
        (4 + n.velocity * 16) +
        '" rx="1.5" fill="#ff9872" opacity="' +
        (part === "Drums" ? 1 : 0.8) +
        '"/>';
    }
  }
  if (from || to < 8)
    s +=
      '<path d="M0 0H' +
      from * 120 +
      "V158H0Z M" +
      to * 120 +
      " 0H960V158H" +
      to * 120 +
      'Z" fill="#10382f" opacity=".73"/>';
  $("chart").innerHTML = s;
  const box = $("selection");
  box.style.left = from * 12.5 + "%";
  box.style.width = (to - from) * 12.5 + "%";
  box.classList.toggle("custom", from > 0 || to < 8);
}
