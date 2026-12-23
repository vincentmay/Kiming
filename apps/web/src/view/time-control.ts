import type { Tournament } from "@bearing/domain";
import { speedOfWords } from "@bearing/domain/lichess";
import type { Speed } from "@bearing/domain/predict";

/** FIDE's three time controls, as its lists are named. */
export const SPEED_NAME: Record<Speed, string> = {
  standard: "Classical",
  rapid: "Rapid",
  blitz: "Blitz",
};

/** The same for the letter the archive keeps a game's pace by; it keeps some without one. */
export const PACE_NAME: Record<string, string> = { s: "Classical", r: "Rapid", b: "Blitz" };

/** The pace of an archive game, where it is not the usual one. */
export const unusualPace = (pace: string): string | undefined =>
  pace === "s" ? undefined : PACE_NAME[pace];

/** "Classical 90+30": how long the players have, from the event's own record of it. */
export function timeControlOf(t: Tournament): string | undefined {
  const tc = t.timeControl;
  if (!tc) return undefined;
  const pace = speedOfWords(tc.text) ?? tc.speed;
  const speed = pace ? SPEED_NAME[pace] : "";
  // "40/5400+30:1800+30" is ninety minutes and thirty seconds a move, then thirty and thirty.
  // Some organisers write the minutes themselves ("90+30", "3+2"): no game has 90 seconds of
  // classical time, nor three of blitz.
  const least = pace === "standard" ? 600 : 60;
  const clock = (tc.clock ?? "")
    .split(":")
    .map((part) => {
      const m = /^(?:\d+\/)?(\d+)(?:\+(\d+))?$/.exec(part.trim());
      if (!m) return "";
      const base = Number(m[1]);
      const minutes = base < least ? String(base) : String(Math.round((base / 60) * 10) / 10);
      return m[2] ? `${minutes}+${m[2]}` : minutes;
    })
    .filter(Boolean)
    .join(", then ");
  const said = [speed, clock].filter(Boolean).join(" ");
  return said || tc.text || undefined;
}
