/**
 * What the original job could reach and a replay cannot, read from the message
 * and the tools the original used. Each line is one plain phrase. It says what
 * is missing, and leaves it to the reader whether the comparison is still fair.
 */

import { plural } from "../../../../shared/plural.js";
import type { RecordedTurn, ToolUse } from "./transcript.js";

/** Commands that need the running Bee Box server, a recording, or an outside account. */
const SERVER_COMMANDS = /\bbbx (?:browser|chat (?:screenshot|retranscribe|trigger|ui)|notify|publish|sync|wakeup)\b/;
const NETWORK_COMMANDS = /\b(?:curl|wget|npx|gh|ssh|rsync)\s/;
/** Kept out of git: uploads, and the engine's own state. */
const UNTRACKED = /(?:^|[\s"'(/])(_tmp\/|\.beebox\/)/;

function commandOf({ name, input }: ToolUse): string {
  return name === "Bash" && typeof input["command"] === "string" ? input["command"] : "";
}

export function missingEvidenceOf(turn: RecordedTurn, { annexed }: { annexed: readonly string[] }): string[] {
  const found: string[] = [];
  const inputs = turn.tools.map((tool) => (tool.name === "Bash" ? commandOf(tool) : JSON.stringify(tool.input)));
  const everything = [turn.message, ...inputs].join("\n");
  if (turn.images > 0) found.push(`${plural(turn.images, "image")} sent with the message`);
  if (/<attachments>/.test(turn.message)) found.push("the files attached to the message");
  for (const file of annexed.filter((name) => everything.includes(name))) found.push(`a file kept outside git: ${file}`);
  for (const name of ["WebSearch", "WebFetch"]) {
    const uses = turn.tools.filter((tool) => tool.name === name).length;
    if (uses > 0) found.push(`the web: the original used ${name} ${plural(uses, "time")}`);
  }
  if (inputs.some((input) => NETWORK_COMMANDS.test(input))) found.push("the network: the original ran a command that uses it");
  if (inputs.some((input) => SERVER_COMMANDS.test(input))) found.push("the running Bee Box server: the original used its browser, screenshots, recordings or notices");
  if (inputs.some((input) => UNTRACKED.test(input))) found.push("files that git does not track, which the original read or wrote");
  if (turn.interrupted) found.push("the original's ending: it was stopped or failed, so there is no full outcome to compare");
  return found;
}
