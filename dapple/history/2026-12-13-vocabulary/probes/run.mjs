// node run.mjs <probe: A|B> <model> <n>  → out/<probe>-<model>.jsonl
import { readFileSync, appendFileSync } from "node:fs";
import { spawn } from "node:child_process";
const [probe, model, n] = [process.argv[2], process.argv[3], Number(process.argv[4])];
const T = import.meta.dirname, blurb = readFileSync(`${T}/blurb.txt`, "utf8").trim();
const items = JSON.parse(readFileSync(`${T}/probe${probe}.json`, "utf8"));
const shuffle = (a, seed) => { let s = seed; const r = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; return a.map((x) => [r(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]); };
function prompt(i) {
  const order = shuffle(items, i + 1);
  if (probe === "A") return `${blurb}\n\nYou have not seen this library's documentation. Below are things in it, described without their names. For each, give the one name you would expect it to have (a noun or short noun phrase, as it would appear in docs), then up to two alternatives.\n\nAnswer ONLY with JSON: an array of {"id": "...", "name": "...", "alternatives": ["...", "..."]} in the order given.\n\n${order.map((x) => `id ${x.id}: ${x.d}`).join("\n\n")}`;
  return `${blurb}\n\nYou have not seen this library's documentation. Below are words from it, each with one line where it appears. For each, say in ONE sentence what you think the word refers to. Guess from the word and the line; do not hedge.\n\nAnswer ONLY with JSON: an array of {"t": "...", "meaning": "..."} in the order given.\n\n${order.map((x) => `${x.t} — ${x.s}`).join("\n")}`;
}
const one = (i) => new Promise((res) => {
  const p = spawn("claude", ["-p", "--model", model], { cwd: `${T}/empty` });
  let out = ""; p.stdout.on("data", (d) => (out += d)); p.on("close", () => res(out)); p.stdin.end(prompt(i));
});
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < n) { const i = next++; const out = await one(i); const m = out.match(/\[[\s\S]*\]/u); let parsed = null; try { parsed = JSON.parse(m?.[0] ?? ""); } catch {} appendFileSync(`${T}/out/${probe}-${model}.jsonl`, JSON.stringify({ i, parsed, raw: parsed ? undefined : out }) + "\n"); }
}));
