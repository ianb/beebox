import { analyze, sketch, clipPreview, type Point, type Clip } from "./expression.js";
import { $, icon } from "./view.js";
import { validEdition, type Take, type Plan, type Edition, barOf } from "./score.js";

export interface Anchor {
  beat: number;
  from: number;
  to: number;
  pass: number;
  edition: string;
  part: string;
  bpm: number;
  lead: boolean;
  previous?: number;
}
interface Note {
  tapAnchor?: Anchor;
  clipAnchor?: Anchor;
  stroke?: Point[];
  clip?: Clip;
  text: string;
  anchor: Anchor;
  taps: number[];
  created: number;
  mark: boolean;
}
interface State {
  version: number;
  notes: Note[];
  takes: Take[];
}
export interface Reply {
  created?: number;
  text: string;
  from: number;
  to: number;
  variation?: string;
  edition?: Edition;
}
const box = document.querySelector("textarea")!;
let wait = 0;
export function notice(text: string) {
  $("toast").textContent = text;
  clearTimeout(wait);
  wait = window.setTimeout(() => ($("toast").textContent = ""), 3200);
}

export async function loadState(): Promise<State> {
  const response = await fetch("/session");
  if (!response.ok) throw new Error("No local session");
  return response.json();
}

export function journal(options: {
  state: State;
  playingTake: () => boolean;
  anchor: () => Anchor;
  replay: (a: Anchor) => void;
  listen: (r: Reply) => void;
  pause: () => boolean;
  resume: () => void;
  score: () => Plan;
  editions: () => Edition[];
  preview: () => void;
  proposal: (edition: Edition) => void;
  trace: (a: Anchor, times: number[]) => void;
}) {
  const { state } = options;
  let tapAnchor: Anchor | undefined, clipAnchor: Anchor | undefined;
  let stroke: Point[] = [];
  let staged: { bytes: Blob; url: string; clip: Clip } | undefined;
  let capture = false;
  let uploading = false;
  let mark: Anchor | undefined;
  let taps: number[] = [];
  let markedNote: Note | undefined;
  let draft: Anchor | undefined;
  let auditionTimer = 0;
  let dirty = false,
    saving = false;
  let replies: Reply[] = [];
  async function save() {
    dirty = true;
    if (saving) return;
    saving = true;
    try {
      while (dirty) {
        dirty = false;
        $("saved").textContent = "Saving…";
        const body = JSON.stringify({ ...state, score: options.score(), editions: options.editions() });
        const res = await fetch("/session", {
          method: "POST",
          headers: { "X-Studio": "1", "Content-Type": "application/json" },
          body,
          keepalive: body.length < 50000,
        });
        if (!res.ok) throw new Error(String(await res.json()));
        state.version = (await res.json()).version;
      }
      $("saved").textContent = "Saved on this Mac";
      void readReplies();
    } catch (e) {
      dirty = true;
      $("saved").textContent = "Unsaved · Export a copy";
      notice(String(e));
    } finally {
      saving = false;
    }
  }
  window.addEventListener("beforeunload", (e) => {
    if (dirty || saving) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  function tag(text: string, action: () => void, name = "play") {
    const b = document.createElement("button");
    b.className = "tag";
    b.innerHTML = icon(name);
    b.append(text);
    b.onclick = action;
    return b;
  }
  function line(a: Anchor) {
    return "Bar " + (barOf(a.beat) + 1) + " · " + a.edition;
  }
  function render() {
    const list = $("notes");
    const bottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 35;
    list.replaceChildren();
    $("pins").replaceChildren();
    const intro = document.createElement("article");
    intro.className = "note guide";
    intro.innerHTML =
      '<div class="by">' +
      icon("wave") +
      'Listening cue</div><p>Try this first. Play bars 6–8 below, then choose Alternate. In bar 7, listen for the highest note. In A it lands with the others. In B it comes in late.</p><button class="listen">' +
      icon("play") +
      "<span>Hear the turn<small>Bars 6–8 · Hand sweep</small></span></button>";
    intro.querySelector("button")!.onclick = () =>
      options.listen({ text: "", from: 6, to: 8, variation: "Hand sweep" });
    list.append(intro);
    const items = [
      ...state.notes.map((n) => ({ n, order: n.created })),
      ...replies.map((r) => ({ r, order: r.created ?? Infinity })),
    ].sort((a, b) => a.order - b.order);
    for (const item of items) {
      const row = document.createElement("article");
      const p = document.createElement("p");
      if ("n" in item) {
        const n = item.n;
        row.className = "note user";
        row.innerHTML =
          '<div class="by">You <time>' +
          new Date(n.created).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) +
          "</time></div>";
        const replay = () => options.replay(n.anchor);
        const b = tag(line(n.anchor), replay, n.mark ? "flag" : "play");
        if (n.mark && !n.text && !n.taps.length && !n.clip && !n.stroke?.length)
          row.append(
            tag(
              "Annotate",
              () => {
                markedNote = n;
                mark = n.anchor;
                update();
                box.focus();
              },
              "edit",
            ),
          );
        b.title = "Replay with context · pass " + n.anchor.pass + " · " + n.anchor.part;
        row.append(b);
        if (n.taps.length)
          row.append(tag(n.taps.length + (n.taps.length === 1 ? " tap" : " taps"), () => audition(n.taps), "tap"));
        if (n.taps.length === 5) row.append(tag("Trace strings", () => options.trace(n.anchor, n.taps), "wave"));
        if (n.stroke?.length) row.append(sketch(n.stroke));
        if (n.clip) row.append(clipPreview(n.clip, "/clip/" + n.clip.id));
        p.textContent = n.text;
        if (n.mark) {
          const pin = document.createElement("button");
          pin.innerHTML = icon("flag");
          pin.style.left = "calc(" + Math.min(98, (n.anchor.beat / 32) * 100) + "% - 4px)";
          pin.title = n.text || line(n.anchor);
          pin.setAttribute("aria-label", "Replay " + pin.title);
          pin.onclick = replay;
          $("pins").append(pin);
        }
      } else {
        const r = item.r;
        row.className = "note";
        row.innerHTML = '<div class="by">' + icon("wave") + "Agent</div>";
        row.append(
          tag((r.variation ? r.variation + " · " : "") + "Bars " + r.from + "–" + r.to, () => options.listen(r)),
        );
        p.textContent = r.text;
      }
      row.append(p);
      list.append(row);
    }
    if (bottom) list.scrollTop = list.scrollHeight;
  }
  $("retry").onclick = async () => {
    $("retry").disabled = true;
    try {
      await fetch("/retry", { method: "POST", headers: { "X-Studio": "1" } });
    } catch {
      notice("Studio server unavailable");
    } finally {
      $("retry").disabled = false;
      void readReplies();
    }
  };
  let latest = 0;
  async function readReplies() {
    const request = ++latest;
    try {
      const res = await fetch("/replies");
      if (!res.ok) throw Error("Reply server unavailable");
      const data: Reply[] = await res.json();
      if (request !== latest) return;
      const status = JSON.parse(res.headers.get("X-Studio-Agent") ?? '{"mode":"manual"}');
      $("agentstatus").textContent =
        status.mode === "error"
          ? status.reason === "proposal"
            ? "The proposed mix still couldn’t play. Your note is saved. Retry to ask for a new version."
            : "Codex could not reply. Your note is saved."
          : status.mode === "thinking"
            ? "Codex is working…" + (status.pending > 1 ? " · " + (status.pending - 1) + " queued" : "")
            : status.mode === "ready"
              ? "Codex ready · Send a note for a reply"
              : "Manual replies only";
      $("retry").hidden = status.mode !== "error";
      $("agentline").dataset.mode = status.mode;
      if (
        !Array.isArray(data) ||
        !data.every(
          (r) =>
            typeof r.text === "string" &&
            Number.isInteger(r.from) &&
            Number.isInteger(r.to) &&
            r.from >= 1 &&
            r.to <= 8 &&
            r.from <= r.to,
        )
      )
        return;
      if (JSON.stringify(data) !== JSON.stringify(replies)) {
        for (const r of data) {
          if (r.edition) {
            if (!validEdition(r.edition) || r.edition.name !== r.variation) {
              notice("Invalid agent revision");
              return;
            }
            options.proposal(r.edition);
          }
        }
        replies = data;
        render();
      }
    } catch {
      if (request === latest) $("agentstatus").textContent = "Waiting for the studio server…";
    }
  }
  void readReplies();
  setInterval(readReplies, 3000);
  function update() {
    const context = $("context");
    context.replaceChildren();
    if (mark)
      context.append(
        tag(
          line(mark) + " ×",
          () => {
            mark = undefined;
            markedNote = undefined;
            update();
          },
          "flag",
        ),
      );
    if (taps.length) {
      context.append(tag(taps.length + (taps.length === 1 ? " tap" : " taps"), () => audition(taps), "tap"));
      context.append(
        tag(
          "Clear",
          () => {
            taps = [];
            update();
          },
          "close",
        ),
      );
    }
    if (stroke.length)
      context.append(
        tag(
          "Gesture ×",
          () => {
            stroke = [];
            $("surface").textContent = "Draw a gesture while you listen";
            update();
          },
          "edit",
        ),
      );
    if (staged) context.append(tag("Clip ×", discardClip, "wave"));
    $("send").disabled =
      uploading ||
      capture ||
      $("talk").dataset.busy === "yes" ||
      $("talk").classList.contains("active") ||
      (!mark && !taps.length && !box.value.trim() && !stroke.length && !staged);
    $("talk").disabled = options.playingTake() || capture || uploading || $("talk").dataset.busy === "yes";
    $("sing").disabled = !!staged || uploading || (capture && singing?.state !== "recording");
    for (const id of ["sing", "tap", "draw"])
      $(id).hidden = $("talk").dataset.busy === "yes" || $("talk").classList.contains("active");
  }
  function audition(times: number[]) {
    const start = performance.now();
    const play = (i: number) => {
      options.preview();
      if (i + 1 < times.length)
        auditionTimer = window.setTimeout(
          () => play(i + 1),
          Math.max(0, start + times[i + 1] - times[0] - performance.now()),
        );
    };
    clearTimeout(auditionTimer);
    play(0);
  }
  function tap() {
    draft ??= options.anchor();
    if (taps.length >= 100 || (taps.length && performance.now() - taps[0] > 30000)) {
      notice("Save or clear this rhythm before adding more.");
      return;
    }
    if (!taps.length) tapAnchor = options.anchor();
    taps.push(performance.now());
    options.preview();
    update();
  }
  function pin() {
    const a = options.anchor();
    mark = a;
    markedNote = { text: "", anchor: a, created: Date.now(), mark: true, taps: [] };
    state.notes.push(markedNote);
    void save();
    render();
    $("notes").scrollTop = $("notes").scrollHeight;
    notice("Marked bar " + (barOf(a.beat) + 1) + " · Add a note anytime");
    update();
  }
  $("mark").onclick = pin;
  $("tap").onpointerdown = (e) => {
    e.preventDefault();
    tap();
  };
  $("tap").onclick = (e) => {
    if (e.detail === 0) tap();
  };
  $("new").onclick = () => box.focus();
  box.onfocus = () => {
    draft ??= options.anchor();
  };
  box.onblur = () => {
    if (!box.value && !stroke.length && !staged && !taps.length) draft = undefined;
  };
  box.oninput = update;
  box.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("send").click();
    }
  };
  const pad = $("surface");
  $("draw").onclick = () => {
    pad.hidden = !pad.hidden;
    $("draw").setAttribute("aria-pressed", String(!pad.hidden));
  };
  let start = 0;
  function move(e: PointerEvent) {
    if (stroke.length >= 2000) return;
    const rect = pad.getBoundingClientRect();
    const a = options.anchor();
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    stroke.push({
      x: clamp((e.clientX - rect.left) / rect.width),
      y: clamp(1 - (e.clientY - rect.top) / rect.height),
      ms: Math.round(e.timeStamp - start),
      beat: a.beat,
      pass: a.pass,
    });
    pad.replaceChildren(sketch(stroke));
  }
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId);
    draft ??= options.anchor();
    stroke = [];
    start = e.timeStamp;
    move(e);
    update();
  };
  pad.onpointermove = (e) => {
    if (pad.hasPointerCapture(e.pointerId)) move(e);
  };
  function discardClip() {
    if (staged) URL.revokeObjectURL(staged.url);
    staged = undefined;
    $("clip").replaceChildren();
    update();
  }
  let singing: MediaRecorder | undefined;
  $("sing").onclick = async () => {
    if (singing?.state === "recording") {
      singing.stop();
      return;
    }
    let stream: MediaStream | undefined;
    const button = $("sing");
    const restore = () => {
      capture = false;
      button.innerHTML = icon("wave") + "Sing";
      button.classList.remove("active");
      update();
    };
    draft ??= options.anchor();
    capture = true;
    update();
    button.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const rec = new MediaRecorder(stream);
      singing = rec;
      clipAnchor = options.anchor();
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        stream?.getTracks().forEach((t) => t.stop());
        button.disabled = true;
        try {
          const bytes = new Blob(chunks, { type: rec.mimeType });
          const clip = { ...(await analyze(bytes)), id: "" };
          staged = { bytes, clip, url: URL.createObjectURL(bytes) };
          $("clip").replaceChildren(clipPreview(clip, staged.url));
        } catch {
          notice("Couldn't decode the clip. Try recording again.");
        } finally {
          restore();
        }
      };
      rec.start();
      button.innerHTML = icon("wave") + "Stop";
      button.classList.add("active");
      button.disabled = false;
      setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 30000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      restore();
      notice("Allow microphone access to record a clip.");
    }
  };
  $("send").onclick = async () => {
    if ($("send").disabled) return;
    const submission = staged;
    if (submission) {
      uploading = true;
      update();
      try {
        const res = await fetch("/clip", { method: "POST", headers: { "X-Studio": "1" }, body: submission.bytes });
        if (!res.ok) throw new Error();
        submission.clip.id = (await res.json()).id;
      } catch {
        notice("Clip could not be saved. Try again.");
        return;
      } finally {
        uploading = false;
        update();
      }
    }
    const entry = {
      stroke,
      tapAnchor: taps.length ? tapAnchor : undefined,
      clipAnchor: submission ? clipAnchor : undefined,
      clip: submission?.clip,
      text: box.value.trim(),
      anchor: mark ?? draft ?? options.anchor(),
      mark: !!mark,
      created: Date.now(),
      taps: taps.map((t) => Math.round(t - taps[0])),
    };
    if (markedNote) Object.assign(markedNote, entry);
    else state.notes.push(entry);
    markedNote = undefined;
    stroke = [];
    pad.textContent = "Draw a gesture while you listen";
    pad.hidden = true;
    $("draw").setAttribute("aria-pressed", "false");
    discardClip();
    mark = undefined;
    draft = undefined;
    taps = [];
    box.value = "";
    update();
    render();
    $("notes").scrollTop = $("notes").scrollHeight;
    void save();
  };
  $("export").onclick = () => {
    const a = document.createElement("a");
    a.download = "evening-tide.json";
    a.href = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ ...state, score: options.score(), editions: options.editions(), replies }, null, 2)],
        { type: "application/json" },
      ),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  let recorder: MediaRecorder | undefined;
  $("talk").onclick = async () => {
    if (recorder?.state === "recording") {
      recorder.stop();
      return;
    }
    const talk = $("talk");
    const set = (label: string, busy: boolean) => {
      talk.innerHTML = icon("mic") + label;
      talk.disabled = busy;
      talk.dataset.busy = busy ? "yes" : "no";
      update();
      talk.disabled = busy;
    };
    draft ??= options.anchor();
    const resume = options.pause();
    let stream: MediaStream | undefined;
    set("Allow mic…", true);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recorder = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        stream?.getTracks().forEach((t) => t.stop());
        talk.classList.remove("active");
        set("Transcribing…", true);
        if (resume) options.resume();
        try {
          const res = await fetch("/talk", {
            method: "POST",
            headers: { "X-Studio": "1" },
            body: new Blob(chunks),
          });
          const result = await res.json();
          if (!res.ok) throw new Error(String(result));
          box.value = (box.value + " " + result.text).trim();
          if (!result.text) notice("No speech detected.");
          update();
        } catch (e) {
          notice(String(e));
        } finally {
          set("Talk", false);
        }
      };
      rec.start();
      talk.classList.add("active");
      set("Stop", false);
      setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 90000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      set("Talk", false);
      if (resume) options.resume();
      notice("No microphone available. Allow microphone access or type a note.");
    }
  };
  if (state.version) $("saved").textContent = "Saved on this Mac";
  render();
  update();
  return { save, tap, pin, update };
}
