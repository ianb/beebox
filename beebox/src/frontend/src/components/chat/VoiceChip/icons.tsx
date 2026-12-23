/** Shared SVG shapes for the voice chip and its menu previews. */

import type { ReactElement } from "react";

function PersonMark(): ReactElement {
  return (
    <>
      <circle cx="4.5" cy="5" r="2.2" />
      <path d="M1 13v-1.5a3.5 3.5 0 0 1 7 0V13" />
    </>
  );
}

function BotMark(): ReactElement {
  return (
    <g transform="translate(19 1)">
      <path d="M4.5 3V1.5M3 1.5h3" />
      <rect x=".8" y="4" width="7.4" height="8" rx="1.5" />
      <path d="M3 9.8h3" />
      <circle cx="3" cy="7" r=".65" fill="currentColor" stroke="none" />
      <circle cx="6" cy="7" r=".65" fill="currentColor" stroke="none" />
    </g>
  );
}

/** The person (or diarized group) and the bot, with an arrow each way: they take turns. */
function ParticipantMarks({ diarizationEnabled }: { diarizationEnabled: boolean }): ReactElement {
  return (
    <>
      <g transform="translate(0 1)">
        {diarizationEnabled ? (
          <>
            <g transform="translate(0 2) scale(.7)"><PersonMark /></g>
            <g transform="translate(4.5 -1) scale(.7)"><PersonMark /></g>
          </>
        ) : <PersonMark />}
      </g>
      <path d="M10 5h6l-2-2M16 11h-6l2 2" />
      <BotMark />
    </>
  );
}

function AnswerMarks({ muted }: { muted: boolean }): ReactElement {
  return <path d={muted ? "M30 4h10M30 8h7M30 12h10" : "M31.5 6a3 3 0 0 1 0 4M35 3.5a6.5 6.5 0 0 1 0 9"} />;
}

/**
 * One human (or diarized group), arrows, and one bot carrying its answer style.
 * The shared bot connects the conversation to its answer channel without
 * drawing it twice or making both participants emit sound.
 *
 * Same four marks as ever, drawn bigger. They used to sit in a 50×16 box at
 * 1:1, which put about 8px and a 1.3px stroke into each one: legible on a
 * desktop, three unrelated glyphs on a phone
 * (`issues/bugs/2026-09-15-mobile-app-bar-crowds-place-label.md`). The dead
 * space between person, arrow, bot and output was most of that width, so
 * closing it and rendering the 41-unit box at 51px buys every mark a quarter
 * more size AND gives the app bar back 7px. Nothing was dropped to pay for it.
 *
 * A reduced two-mark face was tried here first and rejected by the boxholder:
 * the redrawn arrows were cruder than these, the mute mark did not read, and
 * it had been applied at desktop width where nothing was wrong. Shrink the
 * spacing before the vocabulary.
 */
export function ConversationIcon({ muted, diarizationEnabled }: {
  muted: boolean;
  diarizationEnabled: boolean;
}): ReactElement {
  return (
    <svg className="w-[51px] h-5 shrink-0" viewBox="0 0 41 16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <ParticipantMarks diarizationEnabled={diarizationEnabled} />
      <AnswerMarks muted={muted} />
    </svg>
  );
}

/** The same bot and output marks, isolated for the answer-channel menu row. */
export function SpeakerIcon({ muted }: { muted: boolean }): ReactElement {
  return (
    <svg className="w-[26px] h-5 shrink-0" viewBox="19 0 22 16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <BotMark />
      <AnswerMarks muted={muted} />
    </svg>
  );
}
