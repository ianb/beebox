/** The measurements for one slice, as text a survey worker reads first. */
import type { Clone } from "./clones.js";
import type { Facts, FileFacts } from "./schema.js";

const SHOWN = 6;

function list(paths: string[]): string {
  const short = paths.slice(0, SHOWN).map((path) => path.replace(/^beebox\/src\//, ""));
  return paths.length > SHOWN ? `${short.join(", ")} and ${String(paths.length - SHOWN)} more` : short.join(", ");
}

function describe(file: FileFacts): string {
  const out = [
    `${file.path}  ${String(file.lines)} lines; reached by ${file.reach.join(",") || "NOTHING"}; ` +
      `${String(file.testImporters)} test importers; created ${file.created}, changed ${file.lastChange}, ${String(file.commits)} commits`,
  ];
  if (file.importers.length > 0) out.push(`  imported by: ${list(file.importers)}`);
  if (file.namedBy.length > 0) out.push(`  named by: ${list(file.namedBy)}`);
  if (file.testOnlyExports.length > 0) {
    const names = file.testOnlyExports.map((entry) => `${entry.name}:${String(entry.line)}${entry.inFile ? "" : " (unused in the file too)"}`);
    out.push(`  exports no other product file imports: ${names.join(", ")}`);
  }
  return out.join("\n");
}

/** Below this many matching tokens, a repeat is usually a shared idiom. */
const CLONE_TOKENS = 70;

export function packetFor(params: { facts: Facts; slice: string; clones: Clone[] }): string {
  const files = params.facts.files.filter((file) => file.slice === params.slice);
  const paths = new Set(files.map((file) => file.path));
  const total = files.reduce((sum, file) => sum + file.lines, 0);
  const site = ({ path, lines }: Clone["a"]): string => `${path}:${lines.join("-")}`;
  const clones = params.clones
    .filter((clone) => clone.tokens >= CLONE_TOKENS && (paths.has(clone.a.path) || paths.has(clone.b.path)))
    .map((clone) => `  ${site(clone.a)} ~ ${site(clone.b)}`);
  return [
    `Slice ${params.slice}: ${String(files.length)} files, ${String(total)} lines`,
    ...files.map(describe),
    "Repeated code (names and literals ignored; leads only):",
    ...clones,
  ].join("\n");
}
