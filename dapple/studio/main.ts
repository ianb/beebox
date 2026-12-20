import { Player } from "./audio.js";
import {
  bars,
  barOf,
  keys,
  parts,
  compose,
  applyTake,
  stringAt,
  startOf,
  type Plan,
  type Edition,
  type Part,
  type Voice,
  type Hit,
  type Take,
} from "./score.js";
import { journal, loadState, notice, type Anchor } from "./journal.js";
import { $, init, setIcon, input, select, draw, ring, labelStrings } from "./view.js";

init();
const state = await loadState();
const original = compose(false);
const variations = [compose(true), ...state.takes.map((t) => applyTake(original, t))];
let variation = variations.at(-1)!;
let edition = state.takes.length ? variation : original;
let from = 0,
  to: number = bars,
  lead = false,
  bpm = 92,
  alternate = false;
let focus: Part = "Strings",
  muted = false;
let recording: Take | undefined;

function plan(): Plan {
  return { from, to, lead, bpm, edition };
}
function liveVoice() {
  return select("voice").value as Voice;
}
function mix() {
  const amount = Number(input("focus").value);
  $("mixTip").textContent = amount === 0
    ? "Choose a part, then slide toward Solo to hear " + focus.toLowerCase() + " more clearly."
    : amount === 100
      ? focus + " only. Slide back to Full mix to hear everyone."
      : "Listening for " + focus.toLowerCase() + ". Full mix brings the other parts back up.";
  for (const id of ["level", "focus"]) input(id).style.setProperty("--fill", input(id).value + "%");
  player.band?.mix(focus, Number(input("focus").value) / 100, muted ? 0 : Number(input("level").value) / 100);
}
const player = new Player(
  plan,
  (old) => {
    if (old.recording && recording) finish();
    else if (alternate) {
      edition = edition === original ? variation : original;
      paint();
    }
  },
  mix,
);

function anchor(): Anchor {
  const c = player.current();
  const beat = Math.max(0, c?.beat ?? player.heldBeat);
  const pass = c?.visit.pass ?? 0;
  const previous = c && player.history.find((v) => v.pass === c.visit.pass - 1);
  return {
    beat,
    pass,
    edition: c?.visit.plan.edition.name ?? edition.name,
    part: focus,
    from,
    to,
    bpm,
    lead,
    previous: previous && c && beat - c.visit.first < 1 ? previous.plan.to * 4 - 0.01 : undefined,
  };
}
const log = journal({
  state,
  anchor,
  playingTake: () => !!recording,
  score: plan,
  editions: () => [original, ...variations],
  trace: (a, times) => {
    if (recording) {
      notice("Finish the take first.");
      return;
    }
    if (times[4] * a.bpm >= 240000) {
      notice("Try five taps within one bar.");
      return;
    }
    const bar = barOf(a.beat),
      id = crypto.randomUUID();
    const hits: Hit[] = times.map((ms, lane) => ({
      beat: bar * 4 + (ms * a.bpm) / 60000,
      pitch: stringAt(bar * 4, lane),
      lane,
      part: "Strings",
      velocity: 0.72,
      duration: 1.8,
      offset: 0,
      id: id + "/" + lane,
    }));
    bpm = a.bpm;
    input("tempo").value = String(bpm);
    alternate = false;
    recording = { id, name: "Take " + (state.takes.length + 1), voice: liveVoice(), hits };
    finish();
    lead = false;
    range(bar, bar + 1, true);
  },
  proposal: (next) => {
    if (!variations.some((v) => v.name === next.name)) {
      variations.push(next);
      listTakes();
      select("takes").value = String(variations.indexOf(variation));
    }
  },
  pause: () => {
    const active = player.active;
    if (active) toggle();
    return active;
  },
  resume: () => {
    if (!player.active) toggle();
  },
  preview: () => {
    const b = player.unlock();
    b.play(
      { beat: 0, lane: 1, pitch: 1, duration: 0.15, velocity: 1, offset: 0, part: "Drums", id: "tap" },
      "epiano",
      b.ctx.currentTime,
      0.18,
      true,
    );
  },
  listen: (r) => {
    if (recording) {
      notice("Finish the current take first.");
      return;
    }
    const choice = [original, ...variations].find((v) => v.name === r.variation);
    if (r.variation && !choice) {
      notice("That variation is unavailable.");
      return;
    }
    if (choice) choose(choice, false);
    lead = false;
    range(r.from - 1, r.to, true);
  },
  replay: (a) => {
    if (recording) {
      notice("Finish the current take first.");
      return;
    }
    choose([original, ...variations].find((v) => v.name === a.edition) ?? original, false);
    bpm = a.bpm;
    input("tempo").value = String(bpm);
    focus = parts.find((p) => p === a.part) ?? "Strings";
    mix();
    lead = true;
    const bar = barOf(a.beat);
    if (a.previous !== undefined && barOf(a.previous) !== bar - 1) {
      notice("Near a loop wrap · replaying the preceding bar first");
      lead = false;
      from = a.from;
      to = a.to;
      player.begin(Math.max(a.from * 4, (a.to - 1) * 4));
      paint();
    } else range(bar, Math.min(bars, bar + 2), true);
  },
});
function toggle() {
  if (player.active) {
    player.pause();
    if (recording) finish();
  } else {
    let b = player.heldBeat;
    if (b < startOf(plan()) || b >= to * 4 - 0.01) b = startOf(plan());
    player.begin(b);
  }
  paint();
}
function paint() {
  const b = edition !== original;
  setIcon(player.active ? "pause" : "play", "play", player.active ? "Pause" : "Play");
  setIcon(muted ? "muted" : "volume", "mute", muted ? "Unmute" : "Mute");
  log.update();
  $("record").classList.toggle("active", !!recording);
  $("record").querySelector("span")!.textContent = recording ? "Finish take" : "Record take";
  $("lead").disabled = from === 0 || !!recording;
  $("lead").setAttribute("aria-pressed", String(lead && from > 0));
  $("range").textContent = from + 1 + (to > from + 1 ? "–" + to : "");
  $("alternate").setAttribute("aria-pressed", String(alternate));
  $("alternate").disabled = !!recording;
  $("loopTip").textContent = recording
    ? "Finish your take to change the loop."
    : from === 0
      ? "Press Play to listen. Each column is four beats. Pick one to jump there or drag across several to loop."
      : lead
        ? "Each repeat starts one bar early, at bar " + from + "."
        : "Lead-in adds bar " + from + " before each repeat. Whole piece restores all eight bars.";
  $("compareTip").textContent = recording
    ? "Your playing will become a new B. A stays unchanged."
    : alternate
      ? "Playing " + (b ? "B" : "A") + " now. The next repeat switches to " + (b ? "A" : "B") + "."
      : variation === variations[0]
        ? "In A the notes start together. B strums them. Alternate switches between them on each repeat."
        : "A is the original. B is " + variation.name + ". Alternate switches versions on each repeat.";
  select("voice").disabled = !!recording;
  select("takes").disabled = !!recording;
  input("tempo").disabled = !!recording;
  $("restart").disabled = !!recording;
  for (const el of document.querySelectorAll<HTMLButtonElement>("[data-loop]")) {
    el.classList.toggle("chosen", el.dataset.loop === from + "," + to);
    el.disabled = !!recording;
  }
  for (const el of document.querySelectorAll<HTMLButtonElement>("[data-ed]")) {
    el.classList.toggle("chosen", el.dataset.ed === (b ? "B" : "A"));
    el.disabled = !!recording;
    el.setAttribute("aria-pressed", String(el.classList.contains("chosen")));
  }
  for (const el of document.querySelectorAll<HTMLButtonElement>("[data-part]"))
    el.setAttribute("aria-pressed", String(el.dataset.part === focus));
  select("takes").value = String(variations.indexOf(variation));
  draw(edition, focus, from, to, bpm);
}
function listTakes() {
  select("takes").replaceChildren(...variations.map((take, i) => new Option(take.name, String(i))));
}
function range(lo: number, hi: number, start = false) {
  if (recording) return;
  from = lo;
  to = hi;
  player.heldBeat = startOf(plan());
  if (start || player.active) player.begin(startOf(plan()));
  paint();
}
function choose(v: Edition, restart = true) {
  if (recording) return;
  alternate = false;
  if (v !== original) variation = v;
  edition = v;
  if (player.active && restart) player.swap();
  paint();
}
function finish() {
  const take = recording;
  if (!take) return;
  recording = undefined;
  if (take.hits.length) {
    state.takes.push(take);
    variation = applyTake(original, take);
    variations.push(variation);
    edition = variation;
    listTakes();
    void log.save();
    notice(take.name + " saved as B · " + take.hits.length + " strikes");
  } else notice("No strikes recorded. The previous version is unchanged.");
  paint();
}
function record() {
  if ($("talk").classList.contains("active")) {
    notice("Stop dictation before recording a take.");
    return;
  }
  if (recording) {
    const start = startOf(plan());
    finish();
    player.begin(start);
    return;
  }
  alternate = false;
  const voice = liveVoice();
  recording = { id: crypto.randomUUID(), name: "Take " + (state.takes.length + 1), voice, hits: [] };
  if (!player.active) {
    player.recordNext = true;
    player.begin(startOf(plan()), true);
  } else {
    const v = player.history.at(-1)!;
    if (v.end - player.ctx.currentTime < 0.6) {
      player.recordNext = true;
      player.begin(startOf(plan()), true);
    } else player.punch();
  }
  paint();
}
function strike(lane: number, strength = 0.85, stamp = performance.now()) {
  const band = player.unlock();
  const current = player.current(stamp);
  const beat = Math.max(0, current?.beat ?? player.heldBeat);
  const pitch = stringAt(Math.max(beat, startOf(plan())), lane);
  const h: Hit = { id: "live", part: "Strings", pitch, lane, beat, velocity: strength, duration: 1.8, offset: 0 };
  band.play(h, liveVoice(), band.ctx.currentTime, (h.duration * 60) / bpm, true);
  ring(lane);
  if (recording && current?.visit.recording && current.beat >= from * 4 && current.beat < to * 4) {
    recording.hits.push({ ...h, id: recording.id + "/" + recording.hits.length });
  }
}
$("play").onclick = toggle;
$("restart").onclick = () => {
  player.begin(startOf(plan()));
  paint();
};
const tips = input("tips");
try {
  tips.checked = localStorage.getItem("studio.hints") !== "off";
} catch {
  // Storage can be blocked even when the local studio is available.
}
document.body.classList.toggle("hideTips", !tips.checked);
tips.onchange = () => {
  document.body.classList.toggle("hideTips", !tips.checked);
  try {
    localStorage.setItem("studio.hints", tips.checked ? "on" : "off");
  } catch {
    notice("Hint preference applies to this tab only.");
  }
};
$("help").onclick = () => $<HTMLDialogElement>("guide").showModal();
$("mute").onclick = () => {
  muted = !muted;
  mix();
  paint();
};
$("record").onclick = record;
input("level").oninput = () => {
  muted = false;
  mix();
  setIcon("volume", "mute", "Mute");
};
input("focus").oninput = mix;
input("tempo").onchange = () => {
  bpm = Math.round(Math.max(55, Math.min(160, Number(input("tempo").value) || bpm)));
  input("tempo").value = String(bpm);
  if (player.active) player.begin(Math.max(startOf(plan()), player.beat()));
  paint();
};
$("lead").onclick = () => {
  lead = !lead;
  range(from, to);
};
$("alternate").onclick = () => {
  alternate = !alternate;
  paint();
  if (alternate && !player.active) toggle();
};
select("takes").onchange = () => choose(variations[Number(select("takes").value)]);
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-part]")) {
  b.onclick = () => {
    focus = b.dataset.part as Part;
    mix();
    paint();
  };
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-loop]")) {
  b.onclick = () => {
    const [lo, hi] = b.dataset.loop!.split(",").map(Number);
    range(lo, hi);
  };
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-ed]"))
  b.onclick = () => choose(b.dataset.ed === "A" ? original : variation);

const timeline = $("timeline");
function hitBar(e: PointerEvent) {
  const rect = timeline.getBoundingClientRect();
  return Math.max(0, Math.min(7, Math.floor(((e.clientX - rect.left) * 8) / rect.width)));
}
let drag: number | undefined;
timeline.onpointerdown = (e) => {
  if (recording || (e.target as Element).closest("#pins") || e.button !== 0) return;
  timeline.setPointerCapture(e.pointerId);
  drag = hitBar(e);
};
timeline.onpointermove = (e) => {
  if (drag === undefined) return;
  const end = hitBar(e);
  draw(edition, focus, Math.min(drag, end), Math.max(drag, end) + 1, bpm);
};
function seek(index: number) {
  if (recording) return;
  if (index < from || index >= to) {
    from = 0;
    to = 8;
  }
  player.begin(index * 4);
  paint();
}
timeline.onpointerup = (e) => {
  if (drag === undefined) return;
  const end = hitBar(e);
  if (end === drag) seek(end);
  else range(Math.min(drag, end), Math.max(drag, end) + 1);
  drag = undefined;
};
timeline.onpointercancel = () => {
  drag = undefined;
  paint();
};
$("barlabels").onclick = (e) => {
  const b = (e.target as Element).closest("button");
  if (e.detail === 0 && b) seek(Number(b.dataset.bar));
};
const strings = $("strings");
const fingers = new Map<number, { x: number; t: number }>();
function touch(e: PointerEvent) {
  const rect = strings.getBoundingClientRect();
  const x = Math.max(0, Math.min(4.999, ((e.clientX - rect.left) * 5) / rect.width));
  const end = Math.floor(x);
  const last = fingers.get(e.pointerId);
  const strength = e.pressure && e.pressure !== 0.5 ? 0.42 + 0.58 * e.pressure : 0.84;
  if (last) {
    const step = Math.sign(x - last.x);
    for (let i = Math.floor(last.x); i !== end; i += step) {
      const t = last.t + (((step > 0 ? i + 1 : i) - last.x) / (x - last.x)) * (e.timeStamp - last.t);
      strike(i + step, strength, t);
    }
  } else strike(end, strength, e.timeStamp);
  fingers.set(e.pointerId, { x, t: e.timeStamp });
}
strings.onpointerdown = (e) => {
  if (e.button === 0) {
    strings.setPointerCapture(e.pointerId);
    touch(e);
  }
};
strings.onpointermove = (e) => {
  if (!fingers.has(e.pointerId)) return;
  const batch = e.getCoalescedEvents?.();
  for (const point of batch?.length ? batch : [e]) touch(point);
};
strings.onlostpointercapture = (e) => {
  fingers.delete(e.pointerId);
};
Array.from(strings.children).forEach((b, i) => {
  (b as HTMLButtonElement).onclick = (e) => {
    if (e.detail === 0) strike(i);
  };
  b.addEventListener("animationend", () => b.classList.remove("ring"));
});
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || $<HTMLDialogElement>("guide").open) return;
  const target = (e.target as HTMLElement).tagName;
  if (["TEXTAREA", "SELECT", "INPUT"].includes(target)) return;
  const k = e.key.toLowerCase();
  if (k === " ") {
    if (
      target === "BUTTON" &&
      (e.target as HTMLElement).matches(":focus-visible") &&
      (e.target as HTMLElement).id !== "play"
    )
      return;
    e.preventDefault();
    toggle();
  } else if (keys.includes(k) && k.length === 1) strike(keys.indexOf(k), 0.85, e.timeStamp);
  else if (k === "r") record();
  else if (k === "m") log.pin();
  else if (k === "t") log.tap();
  else if (k === "1" || k === "2") choose(k === "1" ? original : variation);
  else if (k === "enter" && target !== "BUTTON") $("send").click();
});
let midi: MIDIAccess | undefined;
function bindMidi() {
  if (!midi) return;
  midi.inputs.forEach((port) => {
    port.onmidimessage = (e) => {
      if (!e.data) return;
      const [cmd, n, v] = e.data;
      if ((cmd & 240) === 144 && v > 0) strike((((n - 60) % 5) + 5) % 5, v / 127, e.timeStamp);
      if ((cmd & 240) === 176 && n === 1) {
        input("focus").value = String((v / 127) * 100);
        mix();
      }
    };
  });
  $("midi").classList.toggle("active", midi.inputs.size > 0);
  $("midi").title = Array.from(midi.inputs.values(), (p) => p.name).join(", ") || "Waiting for a MIDI input";
}
$("midi").onclick = async () => {
  if (midi) {
    midi.onstatechange = null;
    midi.inputs.forEach((p) => {
      p.onmidimessage = null;
    });
    midi = undefined;
    $("midi").classList.remove("active");
    notice("MIDI disconnected");
    return;
  }
  if (!navigator.requestMIDIAccess) {
    notice("Web MIDI unavailable here. Try Chrome or play A S D F G.");
    return;
  }
  player.unlock();
  try {
    midi = await navigator.requestMIDIAccess({ sysex: false });
    midi.onstatechange = bindMidi;
    bindMidi();
    notice(midi.inputs.size ? "MIDI connected · Play from middle C" : "Waiting for a MIDI input");
  } catch {
    notice("MIDI access unavailable. You can still use A S D F G.");
  }
};
let last = "";
function frame() {
  const c = player.current();
  const beat = c?.beat ?? player.heldBeat;
  const shown = Math.max(recording ? startOf(plan()) : 0, beat);
  $("needle").style.left = Math.min(100, (shown / 32) * 100) + "%";
  const key = [Math.floor(beat), c?.visit.pass, recording?.hits.length, player.active, from, to, lead].join(":");
  if (last !== key) {
    last = key;
    labelStrings(shown);
    $("counter").textContent = String(barOf(shown) + 1).padStart(2, "0") + "." + ((Math.floor(shown) % 4) + 1);
    $("pass").textContent = player.active ? "PASS " + String(c?.visit.pass).padStart(2, "0") : "Ready";
    const remaining = Math.min(8, Math.ceil(from * 4 - beat));
    $("hint").textContent = recording
      ? remaining > 0
        ? "Count in · " + remaining + " beats"
        : "Recording · " + recording.hits.length + " strikes · Ends at bar " + to
      : "Sweep across the strings or play A S D F G.";
  }
  requestAnimationFrame(frame);
}
listTakes();
paint();
mix();
frame();
