// node run2.mjs <probe: C|D|E> <model> <n>
import { readFileSync, appendFileSync } from "node:fs";
import { spawn } from "node:child_process";
const [probe, model, n] = [process.argv[2], process.argv[3], Number(process.argv[4])];
const T = import.meta.dirname, blurb = readFileSync(`${T}/blurb.txt`, "utf8").trim();
const items = JSON.parse(readFileSync(`${T}/probe${probe}.json`, "utf8"));
const rng = (seed) => { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; };
const shuffle = (a, r) => a.map((x) => [r(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const jobs = [];
if (probe === "C") for (let i = 0; i < n; i++) { const r = rng(i + 7); const order = shuffle(items, r);
  jobs.push({ key: `${i}`, prompt: `${blurb}\n\nYou have not seen this library's documentation. Its vocabulary is being designed. For each thing below, choose the ONE name from the options that you would understand most readily and be least likely to confuse with something else in a drawing library. Also list any options that would mislead you (you would take them to mean something else), with what you would take them to mean.\n\nAnswer ONLY with JSON: an array of {"id": "...", "best": "...", "misleading": [{"name": "...", "takenAs": "..."}]} in the order given.\n\n${order.map((x) => `id ${x.id}: ${x.d}\n  options: ${shuffle(x.o, r).join(" | ")}`).join("\n\n")}` }); }
if (probe === "D") for (const x of items) for (let i = 0; i < n; i++) jobs.push({ key: `${x.id}#${i}`, prompt: `${blurb}\n\nYou have not seen this library's documentation. Here is one line from it:\n\n${x.q}\n\nAnswer in at most three sentences. Guess from the words; do not hedge and do not ask for more context.` });
if (probe === "E") for (const x of items) for (let i = 0; i < n; i++) jobs.push({ key: `${x.id}#${i}`, prompt: `${blurb}\n\n${x.card}\n\nTask: ${x.task}\n\nYou have no other documentation: guess the options from what you know of SVG and similar libraries. Reply with ONLY the body of draw as TypeScript, no explanation.` });
const one = (p) => new Promise((res) => { const c = spawn("claude", ["-p", "--model", model], { cwd: `${T}/empty` }); let out = ""; c.stdout.on("data", (d) => (out += d)); c.on("close", () => res(out)); c.stdin.end(p); });
let next = 0;
await Promise.all(Array.from({ length: 5 }, async () => { while (next < jobs.length) { const j = jobs[next++]; const out = await one(j.prompt); let parsed = null; if (probe === "C") { try { parsed = JSON.parse(out.match(/\[[\s\S]*\]/u)?.[0] ?? ""); } catch {} } appendFileSync(`${T}/out/${probe}-${model}.jsonl`, JSON.stringify({ key: j.key, parsed, raw: parsed ? undefined : out }) + "\n"); } }));
