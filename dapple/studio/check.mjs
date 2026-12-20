// Node 24, no browser or devices needed.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { compose, applyTake, events, startOf, stringAt, validEdition } from "./score.ts";
import { pitchFrame } from "./expression.ts";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const base = compose(false);
test("hand sweep changes attacks, leaving pitches, identity and drums alone", () => {
  const version = compose(true);
  assert.deepEqual(
    version.hits.map(({ offset, ...h }) => h),
    base.hits.map(({ offset, ...h }) => h),
  );
  assert.equal(stringAt(20, 4), 69);
  assert.equal(stringAt(24, 4), 68);
  assert.equal(version.hits.find((h) => h.id === "return/7/Strings/4/0").offset, 0.42);
  assert.equal(new Set(version.hits.map((h) => h.id)).size, version.hits.length);
});
test("ranges include the lead-in exactly once and exclude the next bar", () => {
  const plan = { from: 5, to: 7, lead: true, bpm: 120, edition: compose(true) };
  assert.equal(startOf(plan), 16);
  const queue = events(plan);
  assert.ok(queue.every((e) => e.at >= 0 && e.at < 6));
  assert.equal(queue[0].at, 0);
  assert.equal(queue.find((e) => e.hit.id === "return/7/Strings/4/0").at, 4.42);
  assert.ok(events({ ...plan, lead: false }).every((e) => e.hit.beat >= 20));
});
test("one-bar take preserves other voices, other bars and input events", () => {
  const input = { ...base.hits[0], id: "played", beat: 6.071, pitch: 72 };
  const mix = applyTake(base, { name: "take", voice: "kalimba", hits: [input] });
  assert.equal(mix.hits.at(-1).voice, "kalimba");
  assert.equal(mix.hits.at(-1).beat, 6.071);
  assert.equal(mix.voice, "epiano");
  assert.ok(mix.hits.includes(base.hits[0]));
  assert.deepEqual(
    mix.hits.filter((h) => h.part !== "Strings"),
    base.hits.filter((h) => h.part !== "Strings"),
  );
  assert.equal(mix.hits.filter((h) => h.part === "Strings" && h.beat >= 4 && h.beat < 8).length, 1);
  assert.equal(input.voice, undefined);
});
test("rough pitch estimates retain silence and follow tones", () => {
  const frame = new Float32Array(680);
  assert.equal(pitchFrame(frame, 16000), null);
  for (const f of [110, 220, 330, 440, 523, 660]) {
    for (let i = 0; i < frame.length; i++) frame[i] = 0.25 * Math.sin((2 * Math.PI * f * i) / 16000);
    assert.ok(Math.abs(pitchFrame(frame, 16000) - f) < f * 0.025);
  }
});
test("only valid agent editions with distinct names enter the reply log", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-agent-"));
  const run = (mode, input) =>
    spawnSync(process.execPath, ["studio/agent.mjs", mode], {
      env: { ...process.env, STUDIO_DIR: dir },
      input: JSON.stringify(input),
      encoding: "utf8",
    });
  const edition = { ...base, name: "Mix Thin" };
  assert.ok(validEdition(edition));
  assert.ok(!validEdition({ ...edition, hits: [{ ...base.hits[0], pitch: 999 }] }));
  const message = { text: "Try this", from: 5, to: 7, edition };
  assert.equal(run("reply", message).status, 0);
  assert.equal(run("reply", message).status, 1);
  assert.equal(JSON.parse(run("read").stdout).editions.at(-1), "Mix Thin");
  assert.equal(JSON.parse(await readFile(join(dir, "replies.json"), "utf8")).length, 1);
});

import { studioAgent, makeReply } from "./codex.mjs";

test("studio serializes notes, skips bare marks and resumes across restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-queue-"));
  const entry = (text, created) => ({ created, text, anchor: { edition: "Original" }, taps: [], stroke: [] });
  const data = { notes: [entry("previously answered", 1)] };
  let release;
  const waiting = new Promise((done) => {
    release = done;
  });
  const calls = [];
  const options = {
    dir,
    state: () => data,
    manual: async () => [],
    turn: async ({ thread, prompt }) => {
      calls.push([thread, JSON.parse(prompt.split("\n").at(-1)).note.text]);
      await waiting;
      return { thread: "abc", answer: { text: "Listened to the request", from: 1, to: 2, mix: "", edits: [] } };
    },
  };
  const agent = await studioAgent(options);
  data.notes.push(entry("", 2));
  await agent.pump();
  assert.equal(calls.length, 0);
  data.notes[1] = entry("first", 3);
  const task = agent.pump();
  data.notes.push(entry("second", 4));
  await agent.pump();
  assert.deepEqual(agent.status(), { mode: "thinking", pending: 2 });
  release();
  await task;
  assert.equal(agent.replies().length, 2);
  agent.close();
  const again = await studioAgent(options);
  await again.pump();
  data.notes.push(entry("third", 5));
  await again.pump();
  assert.deepEqual(calls, [
    [null, "first"],
    ["abc", "second"],
    ["abc", "third"],
  ]);
  assert.equal(again.replies().length, 3);
});
test("a failed turn waits for explicit retry and does not lose the note", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-retry-"));
  const data = { notes: [] };
  let attempts = 0;
  const agent = await studioAgent({
    dir,
    state: () => data,
    manual: async () => [],
    turn: async () => {
      if (++attempts === 1) throw Error("expected test failure");
      return { thread: "abc", answer: { text: "Here", from: 1, to: 1, mix: "", edits: [] } };
    },
  });
  data.notes.push({ created: 1, text: "test", anchor: { edition: "Original" } });
  await agent.pump();
  await agent.pump();
  assert.deepEqual(agent.status(), { mode: "error", pending: 1 });
  assert.equal(attempts, 1);
  await agent.retry();
  assert.deepEqual(agent.status(), { mode: "ready", pending: 0 });
  assert.equal(agent.replies().length, 1);
});
test("agent edit scopes a variation and leaves the original intact", () => {
  const edit = { part: "Drums", lane: 2, beat: -1, from: 1, to: 2, shiftMs: 0, transpose: 0, gain: 0.5 };
  const request = { text: "Quieter hats", from: 1, to: 2, mix: "Soft", edits: [edit] };
  const { edition } = makeReply(request, { base, editions: [base] });
  for (const [i, h] of base.hits.entries()) {
    const selected = h.beat < 8 && h.part === "Drums" && h.lane === 2;
    assert.deepEqual(edition.hits[i], { ...h, velocity: h.velocity * (selected ? 0.5 : 1) });
  }
  assert.throws(() => makeReply({ ...request, edits: [{ ...edit, beat: 3.99 }] }, { base, editions: [base] }));
});

test("a rejected mix gets one correction in the same thread and publishes only the corrected version", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-correction-"));
  const data = { notes: [] };
  const calls = [];
  const agent = await studioAgent({
    dir,
    state: () => data,
    manual: async () => [],
    turn: async ({ thread, prompt }) => {
      calls.push({ thread, prompt });
      const edit = { part: "Strings", lane: 4, beat: 0, from: 1, to: 8, shiftMs: 1280, transpose: 0, gain: 1 };
      if (calls.length === 3 || calls.length === 5) edit.shiftMs = 800;
      return { thread: "abc", answer: { text: "Strum", from: 1, to: 8, mix: "Pulse", edits: [edit] } };
    },
  });
  data.notes.push({ created: 1, text: "More electronic", anchor: { edition: "Original" } });
  await agent.pump();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].thread, "abc");
  assert.match(calls[1].prompt, /1280.*900/);
  assert.deepEqual(agent.status(), { mode: "error", pending: 1, reason: "proposal" });
  assert.equal(agent.replies().length, 0);
  await agent.retry();
  assert.equal(agent.replies().length, 1);
  assert.ok(validEdition(agent.replies()[0].edition));
  data.notes.push({ created: 2, text: "Another", anchor: { edition: "Original" } });
  await agent.pump();
  assert.equal(calls.length, 5);
  assert.equal(agent.status().pending, 0);
  assert.equal(agent.replies().length, 2);
});
