import type { Stint, Tenure } from "@bearing/domain";
import { joinDated, startDay } from "./tenure";

const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** A month, or a year alone where it is not this one: "Mar 2026", "2019". */
function monthOf(day: string): string {
  const year = day.slice(0, 4);
  return year === String(new Date().getUTCFullYear())
    ? MONTH_YEAR.format(new Date(`${day.slice(0, 10)}T12:00:00Z`))
    : year;
}

/** A join a source dates, in words: "since 2019", "since Mar 2026". */
export const sinceWords = (day: string) => `since ${monthOf(day)}`;

/**
 * Since when a player is in the team, as far as it is known. A join a source dates is said as
 * such ("since Feb 2019"); a first match is said as that ("first match Mar 2026"), never as a
 * join, and for a coach, who plays none, as the day they were there by at the latest. The line-up's own day says which it is (`fromBy`): Leaguepedia's join, or the
 * first match of the unbroken run in Valve's files; line-ups from before the field are League's
 * from the wiki and Counter-Strike's from Valve. Otherwise the roster history says it; a start
 * that is only where Kiming's records begin is not said at all.
 */
export function sinceOf(
  stint: Stint,
  game: string,
  tenure: Tenure | undefined,
  unknown: boolean,
  /** The first of the stretches that make one spell in the team (`spellStart`). */
  spell?: { first: Tenure; unknown: boolean },
): string | undefined {
  const seen = (day: string) =>
    `${/coach|manager|analyst/i.test(stint.role) ? "since at least" : "first match"} ${monthOf(day)}`;
  if (spell && spell.first !== tenure) {
    if (joinDated(spell.first)) return sinceWords(spell.first.from!);
    return spell.unknown ? undefined : seen(startDay(spell.first)!);
  }
  if (stint.from) {
    const by = stint.fromBy ?? (game === "lol" ? "leaguepedia" : game === "cs2" ? "valve" : "");
    // A squad whose team changed its name late in 2019 is dated from the new name on: earlier
    // than that the record does not reach.
    if (by === "leaguepedia")
      return sinceWords(stint.from) + (stint.from < "2020" ? " or earlier" : "");
    if (by === "valve") return seen(stint.from);
  }
  if (!tenure || tenure.to) return undefined;
  if (joinDated(tenure)) return sinceWords(tenure.from!);
  const first = startDay(tenure);
  if (!first || unknown) return undefined;
  return seen(first);
}
