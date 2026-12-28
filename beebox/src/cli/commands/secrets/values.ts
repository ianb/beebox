/**
 * `bbx engine secrets set` and `rm`: store, rotate or remove a value. A value
 * comes from stdin or a hidden prompt, never argv (`command.ts` says why).
 */

import type { UnitHostLayout } from "../../../core/secrets/box-copy.js";
import { removeSecret, setSecret } from "../../../core/secrets/lifecycle.js";
import { probeSecret } from "../../../core/secrets/probe-registry.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { promptHidden } from "../../lib/prompt-hidden.js";
import { failWith, refuseIfUnconfirmedAgent } from "../../lib/secrets-guard.js";
import { openHostMaster, refreshCopies, slugsGranted } from "./host-master.js";

/** The flag to repeat in a command this one names. */
function confirmedFlag(agentConfirmed: boolean | undefined): string {
  return agentConfirmed === true ? " --agent-confirmed" : "";
}

/** Read a piped value from stdin (everything up to EOF, one trailing newline stripped). */
async function readStdinValue(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf-8").replace(/\r?\n$/, "");
}

/**
 * Where the value comes from: piped stdin when this is not a terminal,
 * otherwise a no-echo prompt. Never argv.
 */
async function readSecretValue(name: string): Promise<string> {
  if (process.stdin.isTTY !== true) return readStdinValue();
  return promptHidden({
    label: `Value for "${name}" (input hidden): `,
    noTtyMessage: "stdin is not an interactive terminal; pipe the value in instead.",
  });
}

export async function runSetSecret(opts: {
  name: string;
  argvValue?: string | undefined;
  note?: string | undefined;
  formatHint?: string | undefined;
  agentConfirmed?: boolean | undefined;
  /** Omitted, this machine's real layout. */
  layout?: UnitHostLayout | undefined;
  /** Omitted, stdin or a hidden prompt. */
  readValue?: ((name: string) => Promise<string>) | undefined;
}): Promise<void> {
  // Both guards run OUTSIDE the try: they end the process themselves, and
  // funnelling them through the lifecycle catch would reprint their exit as an
  // error message.
  if (opts.argvValue !== undefined) {
    console.error(
      [
        "Refusing to take a secret value from the command line: arguments are visible to",
        "every process on the machine (`ps`) and land in shell history.",
        "",
        `Pipe it instead:  printf %s "$VALUE" | bbx secrets set ${opts.name}`,
        "or run the command with no value argument to be prompted (input hidden).",
      ].join("\n"),
    );
    process.exit(1);
  }
  refuseIfUnconfirmedAgent({ action: "set a secret value", agentConfirmed: opts.agentConfirmed });
  try {
    const open = (soFar?: string) => openHostMaster({
      soFar,
      command: `set ${opts.name}${confirmedFlag(opts.agentConfirmed)}`,
      slugsOf: (store) => slugsGranted(store, opts.name),
      layout: opts.layout,
    });
    // Refuses before asking for the value when only root can finish.
    const master = await open();
    const value = await (opts.readValue ?? readSecretValue)(opts.name);
    await master.onMaster(async () => {
      await setSecret({ name: opts.name, value, note: opts.note, formatHint: opts.formatHint });
      // `setSecret` starts this check without waiting. Its result must be written
      // to the master, and as the hub user, so it ends before either changes.
      await probeSecret({ name: opts.name }).catch((e: unknown) => console.warn(`Could not check "${opts.name}": ${errorMessage(e)}`));
    });
    // Read again: a box may have been granted the key since, during the prompt.
    const now = await open(`Stored "${opts.name}" in the main store, but a box was granted it meanwhile and still lacks the new value.`);
    const granted = slugsGranted(now.before, opts.name);
    console.log(`Stored "${opts.name}" (${String(value.length)} characters). It is granted to ${granted.length === 0 ? "no box yet" : granted.join(", ")}.`);
    await refreshCopies(now.boxes, { take: [opts.name] });
  } catch (e) {
    failWith(e);
  }
}

export async function runRemoveSecret(opts: {
  name: string;
  agentConfirmed?: boolean | undefined;
  /** Omitted, this machine's real layout. */
  layout?: UnitHostLayout | undefined;
}): Promise<void> {
  refuseIfUnconfirmedAgent({ action: "remove a secret", agentConfirmed: opts.agentConfirmed });
  try {
    const master = await openHostMaster({
      command: `rm ${opts.name}${confirmedFlag(opts.agentConfirmed)}`,
      slugsOf: (store) => slugsGranted(store, opts.name),
      layout: opts.layout,
    });
    // The boxes first: when one cannot be written, the main store still has the
    // key and its grants, so running this again finishes the job.
    const removed = master.before.secrets[opts.name];
    if (removed !== undefined) await refreshCopies(master.boxes, {
      drop: opts.name, removed, onFailure: "Not removed from the main store. Fix these boxes and run this again:",
    });
    await master.onMaster(() => removeSecret(opts.name));
    console.log(`Removed "${opts.name}". Any grant naming it now reads as a dangling grant.`);
  } catch (e) {
    failWith(e);
  }
}
