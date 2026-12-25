/**
 * The rule that keeps the sealed test set sealed: a session is replayable only
 * when every entry it holds, in the main transcript and in every subagent
 * file, is dated before the cutoff. One later entry excludes the whole session.
 *
 * The rule runs on the server, before a byte of a session is copied
 * (`server-export.ts`). It fails closed: a session with an unreadable line, a
 * date that does not parse, or no date at all is excluded too.
 *
 * A background job that read a sealed chat, such as its title or review pass,
 * can be older than the cutoff and still quote it. So a session that names a
 * sealed session's id anywhere is excluded as well.
 */

/** Entries dated at or after this moment belong to the sealed test set. */
export const SEALED_FROM = "2026-11-25T00:00:00.000Z";

export type SessionVerdict = "eligible" | "dated-after-cutoff" | "names-a-sealed-session" | "no-dates" | "unreadable";

/**
 * Every `"timestamp"` key in the raw line, nested ones included. A key quoted
 * inside a string has escaped quotes, so text the person pasted does not count.
 */
const TIMESTAMP = /"timestamp"\s*:\s*(?:"([^"]*)"|(\d+))/g;

/** Reads a session's raw lines one at a time, from any number of files, and gives one verdict. */
export class SessionDates {
  private sawDate = false;
  private sawLate = false;
  private sawUnreadable = false;

  constructor(private readonly sealedFrom: string) {}

  observe(line: string): void {
    if (line.trim() === "") return;
    try {
      JSON.parse(line);
    } catch (_e) {
      // A line this rule cannot read could be of any date, so the session is refused.
      this.sawUnreadable = true;
      return;
    }
    for (const [, text, millis] of line.matchAll(TIMESTAMP)) {
      const time = text === undefined ? Number(millis) : Date.parse(text);
      if (Number.isNaN(time)) {
        this.sawUnreadable = true;
        continue;
      }
      this.sawDate = true;
      if (time >= Date.parse(this.sealedFrom)) this.sawLate = true;
    }
  }

  verdict(): SessionVerdict {
    if (this.sawLate) return "dated-after-cutoff";
    if (this.sawUnreadable) return "unreadable";
    return this.sawDate ? "eligible" : "no-dates";
  }
}

/** A session as the exporter knows it: its dates' verdict, and a way to ask whether its files hold some text. */
export interface JudgedSession {
  sessionId: string;
  verdict: SessionVerdict;
  holds: (text: string) => boolean;
}

/** The final verdicts: an eligible session that names a session dated after the cutoff is refused. */
export function refuseSessionsNamingSealed(sessions: readonly JudgedSession[]): Map<string, SessionVerdict> {
  const sealed = sessions.filter(({ verdict }) => verdict !== "eligible").map(({ sessionId }) => sessionId);
  return new Map(sessions.map(({ sessionId, verdict, holds }) => [
    sessionId,
    verdict === "eligible" && sealed.some((id) => holds(id)) ? "names-a-sealed-session" : verdict,
  ]));
}
