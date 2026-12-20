// node studio/agent.mjs read | wait | reply < reply.json
import { readFile, rename, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readAgent } from "./codex.mjs";
import { compose, validEdition } from "./score.ts";

const dir = resolve(process.env.STUDIO_DIR ?? fileURLToPath(new URL(".local", import.meta.url)));
async function read(file, fallback) {
  try {
    return JSON.parse(await readFile(join(dir, file), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return fallback;
    throw e;
  }
}
const state = () =>
  read("session.json", { version: 0, notes: [], takes: [], editions: [compose(false), compose(true)] });
const manual = () => read("replies.json", []);
const replies = async () =>
  [...(await manual()), ...((await readAgent(dir))?.replies ?? [])].sort((a, b) => a.created - b.created);
const mode = process.argv[2];
if (mode === "reply") {
  const parts = [];
  for await (const chunk of process.stdin) parts.push(chunk);
  const r = JSON.parse(Buffer.concat(parts).toString());
  const list = await replies();
  if (
    !Number.isInteger(r.from) ||
    !Number.isInteger(r.to) ||
    r.from < 1 ||
    r.to > 8 ||
    r.from > r.to ||
    typeof r.text !== "string" ||
    !r.text.trim()
  )
    throw Error("Supply text and a 1-based inclusive bar range from/to");
  if (r.edition) {
    if (!validEdition(r.edition) || list.some((old) => old.edition?.name === r.edition.name))
      throw Error("Invalid or duplicate edition. Give each a new name beginning with 'Mix '.");
    r.variation = r.edition.name;
  }
  if (
    r.variation &&
    !r.edition &&
    !(await state()).editions.some((e) => e.name === r.variation) &&
    !list.some((x) => x.edition?.name === r.variation)
  )
    throw Error("Unknown variation");
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `reply-${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify([...(await manual()), { ...r, created: Date.now() }], null, 2));
  await rename(tmp, join(dir, "replies.json"));
  console.log("Reply saved locally.");
} else if (mode === "read" || mode === "wait") {
  let data = await state();
  if (mode === "wait") {
    const version = Number(process.argv[3] ?? data.version);
    while (data.version <= version) {
      await delay(750);
      data = await state();
    }
  }
  const answers = await replies();
  const { notes, takes, version } = data;
  const editions = [
    ...new Set([...data.editions, ...answers.map((a) => a.edition).filter(Boolean)].map((e) => e.name)),
  ];
  console.log(
    JSON.stringify(
      { version, notes, takes, editions, replies: answers.map(({ edition, ...rest }) => rest) },
      null,
      2,
    ),
  );
} else throw Error("Use read, wait [version], or reply < reply.json");
