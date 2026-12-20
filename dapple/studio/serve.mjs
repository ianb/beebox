// Local-only studio. Built from disk at startup. State is kept outside source control.
import { studioAgent } from "./codex.mjs";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rename, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";

const root = fileURLToPath(new URL(".", import.meta.url));
const dir = resolve(process.env.STUDIO_DIR ?? join(root, ".local"));
const session = join(dir, "session.json"),
  replyFile = join(dir, "replies.json");
const port = Number(process.env.PORT ?? 5318);
const run = promisify(execFile);
const js = (
  await build({
    entryPoints: [join(root, "main.ts")],
    bundle: true,
    format: "esm",
    write: false,
    target: "es2022",
  })
).outputFiles[0].contents;
await mkdir(dir, { recursive: true });
async function json(path, initial) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return initial;
    throw e;
  }
}
let state = await json(session, { version: 0, notes: [], takes: [] });
const manual = () => json(replyFile, []);
const agent = await studioAgent({
  dir,
  state: () => state,
  manual,
  enabled: process.env.STUDIO_AGENT !== "manual",
});
let busy = false;
async function transcribe(bytes) {
  const temp = await mkdtemp(join(tmpdir(), "codapple-voice-"));
  try {
    const input = join(temp, "input"),
      audio = join(temp, "speech.wav");
    await writeFile(input, bytes);
    await run(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-i",
        input,
        "-t",
        "90",
        "-ar",
        "16000",
        "-ac",
        "1",
        audio,
      ],
      { timeout: 20000 },
    );
    const { stdout } = await run(
      "whisper-cli",
      [
        "-m",
        process.env.STUDIO_MODEL ?? join(homedir(), ".cache/whisper/ggml-small.en.bin"),
        "-f",
        audio,
        "-np",
        "-nt",
        "-ng",
      ],
      { timeout: 100000 },
    );
    return stdout.trim();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
export const server = createServer(async (req, res) => {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
  );
  const send = (code, value, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type + "; charset=utf-8" });
    res.end(type === "application/json" ? JSON.stringify(value) : value);
  };
  try {
    const host = req.headers.host;
    if (!["127.0.0.1:" + port, "localhost:" + port].includes(host)) return send(403, "Local requests only");
    if (req.method === "GET") {
      if (req.url === "/") return send(200, await readFile(join(root, "index.html")), "text/html");
      if (req.url === "/studio.css") return send(200, await readFile(join(root, "studio.css")), "text/css");
      if (req.url === "/main.js") return send(200, js, "text/javascript");
      if (/^\/clip\/[0-9a-f-]{36}\.(webm|mp4)$/.test(req.url)) {
        const bytes = await readFile(join(dir, req.url.slice(6)));
        res.writeHead(200, {
          "Content-Type": req.url.endsWith(".mp4") ? "audio/mp4" : "audio/webm",
          "Content-Length": bytes.length,
        });
        res.end(bytes);
        return;
      }
      if (req.url === "/session") return send(200, state);
      if (req.url === "/replies") {
        res.setHeader("X-Studio-Agent", JSON.stringify(agent.status()));
        return send(200, [...(await manual()), ...agent.replies()]);
      }
      if (req.url === "/favicon.ico") return send(204, "");
    }
    if (req.method !== "POST" || !["/session", "/talk", "/clip", "/retry"].includes(req.url))
      return send(404, "Not found");
    if (req.headers.origin !== "http://" + host || req.headers["x-studio"] !== "1") return send(403, "Bad origin");
    if (req.url === "/retry") {
      void agent.retry();
      return send(200, agent.status());
    }
    const chunks = [];
    let size = 0;
    for await (const b of req) {
      size += b.length;
      if (size > 8 * 1024 * 1024) return send(413, "Recording or session too large");
      chunks.push(b);
    }
    const bytes = Buffer.concat(chunks);
    if (req.url === "/clip") {
      const id = randomUUID() + (req.headers["content-type"]?.startsWith("audio/mp4") ? ".mp4" : ".webm");
      await writeFile(join(dir, id), bytes, { flag: "wx" });
      return send(200, { id });
    }
    if (req.url === "/talk") return send(200, { text: await transcribe(bytes) });
    const data = JSON.parse(bytes.toString());
    if (!Array.isArray(data.notes) || !Array.isArray(data.takes)) return send(400, "Invalid state");
    if (busy || data.version !== state.version)
      return send(409, "Another window saved first. Export this copy before reloading.");
    busy = true;
    try {
      const next = { ...data, version: state.version + 1 };
      const temp = session + "." + randomUUID();
      await writeFile(temp, JSON.stringify(next, null, 2));
      await rename(temp, session);
      state = next;
      void agent.pump();
      send(200, { version: next.version });
    } finally {
      busy = false;
    }
  } catch (e) {
    console.error(e.message);
    send(
      500,
      req.url === "/talk"
        ? "Check FFmpeg, whisper-cli and the local speech model."
        : "Could not read or save studio data.",
    );
  }
});
server.on("close", () => agent.close());
server.on("listening", () => void agent.pump());
server.listen(port, "127.0.0.1", () =>
  console.log("Codapple studio  http://127.0.0.1:" + port + "/\nSession  " + dir),
);
