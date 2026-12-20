// Check the current decisions without needing a local experiments checkout.
import { readFileSync } from "node:fs";
const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
const credits = new Set(), techniques = new Set();
const counts = { uninvestigated: 0, testing: 0, adopted: 0, discarded: 0, parked: 0 };
function add(set, id) {
  if (set.has(id)) throw Error("Duplicate ID " + id);
  set.add(id);
}
for (const line of read("credits.md").split("\n")) {
  if (!line.startsWith("- ")) continue;
  const id = /^- `credit:([a-z0-9-]+)`/.exec(line)?.[1];
  if (!id) throw Error("Missing credit ID " + line);
  add(credits, id);
}
for (const line of read("techniques.md").split("\n")) {
  if (!line.startsWith("| ") || line.startsWith("| Technique") || line.startsWith("| ---")) continue;
  const match = /^\| `tech:([a-z0-9-]+):([a-z]+)` \|/.exec(line);
  if (!match || !Object.hasOwn(counts, match[2])) throw Error("Bad technique tag " + line);
  add(techniques, match[1]);
  counts[match[2]]++;
  const sources = [...line.matchAll(/`credit:([a-z0-9-]+)`/g)];
  if (!sources.length) throw Error("Missing credit " + line);
  for (const [, id] of sources) if (!credits.has(id)) throw Error("Unknown credit " + id);
}
if (!techniques.size) throw Error("No technique tags found");
console.log(techniques.size, "techniques", counts, credits.size, "credits");
