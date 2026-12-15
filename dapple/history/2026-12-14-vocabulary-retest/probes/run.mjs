// node run.mjs <p1|p2|p3|p4> <model> <n>
import { readFileSync, appendFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
const [probe, model, n] = [process.argv[2], process.argv[3], Number(process.argv[4])];
const T = import.meta.dirname, REPO = process.env.HOME + "/src/dapple", blurb = readFileSync(`${T}/blurb.txt`, "utf8").trim();
const items = JSON.parse(readFileSync(`${T}/${probe}.json`, "utf8")), start = readFileSync(`${REPO}/docs/start.md`, "utf8");
const rng = (seed) => { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; };
const shuffle = (a, r) => a.map((x) => [r(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const jobs = [];
if (probe === "p1") for (const x of items) for (let i = 0; i < n; i++) jobs.push({ key: `${x.id}#${i}`, prompt: `${blurb}\n\nYou have not seen this library's documentation. Here is one line about it:\n\n${x.q}\n\nAnswer in at most three sentences. Guess from the words; do not hedge and do not ask for more context.` });
if (probe === "p2") for (let i = 0; i < n; i++) { const order = shuffle(items, rng(i + 11)); jobs.push({ key: `${i}`, prompt: `${blurb}\n\nYou have not seen this library's documentation. Below are things in it, described without their names. For each, give the one name you would expect it to have (as it would appear in docs or code), then up to two alternatives.\n\nAnswer ONLY with JSON: an array of {"id": "...", "name": "...", "alternatives": ["..."]}.\n\n${order.map((x) => `${x.id}: ${x.d}`).join("\n\n")}` }); }
if (probe === "p3") for (const x of items) for (let i = 0; i < n; i++) jobs.push({ key: `${x.id}#${i}`, prompt: `${blurb}\n\n${x.card}\n\n${x.task}` });
if (probe === "p4") for (const x of items) for (let i = 0; i < n; i++) jobs.push({ key: `${x.id}#${i}`, check: true, prompt: `You are writing a figure with the dapple drawing library. This is its documentation's first page; you have nothing else.\n\n<docs>\n${start}\n</docs>\n\n${x.task}` });
const one = (p) => new Promise((res) => { const c = spawn("claude", ["-p", "--model", model], { cwd: `${T}/empty` }); let out = ""; c.stdout.on("data", (d) => (out += d)); c.on("close", () => res(out)); c.stdin.end(p); });
let next = 0;
await Promise.all(Array.from({ length: 5 }, async () => { while (next < jobs.length) { const j = jobs[next++]; const out = await one(j.prompt); let types;
  if (j.check) { const code = out.match(/```(?:ts|typescript)?\n([\s\S]*?)```/)?.[1] ?? ""; const dir = `${T}/tc/${model}-${j.key.replace("#", "-")}`; mkdirSync(dir, { recursive: true }); writeFileSync(`${dir}/figure.ts`, code);
    const t = spawnSync("node", ["--import", "tsx", "-e", `import("${REPO}/src/headless/sketch-types.ts").then(async m => { const e = await m.checkSketchTypes(["${dir}/figure.ts"]); console.log(JSON.stringify(e.map(x => x.message).slice(0, 4))); })`], { cwd: REPO, encoding: "utf8" }); types = t.stdout.trim() || t.stderr.slice(0, 300); }
  appendFileSync(`${T}/out/${probe}-${model}.jsonl`, JSON.stringify({ key: j.key, raw: out, types }) + "\n"); } }));
