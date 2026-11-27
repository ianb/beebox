/**
 * One `<persona name="…">` block in an assistant message: the role's name
 * above its content, and a rule down the left of the whole block. It looks
 * like a named SpeechChunk, and holds text as well as spoken chunks.
 *
 * Presentational only. Splitting is `splitPersonaParts`
 * (`shared/persona-tags.ts`); spoken chunks inside keep their own playback
 * state styling (SpeechChunk with `inPersona`).
 */

import type { ReactNode } from "react";

/** The small-capitals name above a persona block or a named spoken chunk. */
export function SpeakerLabel({ name }: { name: string }) {
  return <div className="-ml-1 text-[0.625rem] font-semibold uppercase tracking-wide text-card-soft mb-0.5">{name}</div>;
}

export function PersonaSpan({ name, children }: { name: string | undefined; children: ReactNode }) {
  return (
    <div data-persona={name ?? ""} className="my-2 border-l-2 border-warm-300 border-solid pl-3 pr-2 py-1 rounded-r-md">
      {name === undefined ? null : <SpeakerLabel name={name} />}
      {children}
    </div>
  );
}
