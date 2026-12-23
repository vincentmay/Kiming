import { ordinal } from "@bearing/domain";
import { DAY, noonOf } from "@bearing/domain/days";
import { fact, type FactIn } from "~/ui/facts";
import { counted } from "~/view/words";
import type { Day } from "./day";
import type { EventSpan } from "./month";

/** What the top card says: a name, and a line of facts under it. */
export interface Heading {
  name: string;
  line: FactIn[];
}

/** A month: its name, its year and how many matches it holds. */
export function monthHeading({
  month,
  today,
  heldFrom,
  perDay,
  spans,
}: {
  /** "2026-11" */
  month: string;
  today: string;
  /** The first day matches are kept of. */
  heldFrom: string;
  perDay: ReadonlyMap<string, number>;
  spans: EventSpan[];
}): Heading {
  const matches = [...perDay].reduce((n, [k, c]) => n + (k.startsWith(month) ? c : 0), 0);
  const first = heldFrom.slice(0, 7);
  // Events are known before their matches are.
  const untimed =
    !matches && month >= today.slice(0, 7) && spans.some((s) => s.start.startsWith(month));
  const since =
    month === first && !heldFrom.endsWith("-01")
      ? ` since the ${ordinal(Number(heldFrom.slice(8)))}`
      : "";
  return {
    name: new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" }).format(
      noonOf(`${month}-15`),
    ),
    line: [
      fact.lead(month.slice(0, 4)),
      month < first
        ? ""
        : untimed
          ? "Match times not known yet"
          : `${counted(matches, "match")}${since}`,
    ],
  };
}

/** A day: its name, its date, how many matches and how many of them are the viewer's. */
export function dayHeading({
  day,
  offset,
  longDay,
  ahead,
  count,
  yours,
}: {
  day: Day;
  /** How many days from today. */
  offset: number;
  longDay: Intl.DateTimeFormat;
  /** Following is not one day but everything from it on: how many matches that is. */
  ahead?: number;
  /** How many matches the day has, in words. */
  count: string;
  yours: number;
}): Heading {
  const { matches, now, times } = day;
  const at = now + offset * DAY;
  const said = times.day(at, now);
  const near = /^(Today|Tomorrow|Yesterday)$/.test(said);
  const name = near ? said : longDay.format(at);
  const rest =
    ahead === undefined
      ? yours && yours < matches.length
        ? `${yours} of yours`
        : ""
      : ahead > matches.length
        ? `${ahead - matches.length} after that`
        : "";
  return {
    name: ahead === undefined ? name : `From ${near ? name.toLowerCase() : name}`,
    line: [fact.lead(`${times.dayOfMonth(at)} ${times.month(at)}`), count, rest],
  };
}
