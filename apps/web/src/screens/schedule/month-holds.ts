import { type Atlas, isTopEvent, type Match, prominence } from "@bearing/domain";
import { addDays } from "@bearing/domain/days";
import { dayNumber, nameParts } from "~/view/events";
import type { Times } from "~/view/time";
import type { DayFacts, EventSpan } from "./month";
import type { Own } from "./own";

/** The words two names begin with alike: "FIDE World Rapid and Blitz". */
function commonWords(a: string, b: string): string {
  if (a === b) return a;
  const [x, y] = [a.split(" "), b.split(" ")];
  const bare = (word = "") => word.replace(/[:,]$/, "");
  const n = x.findIndex((word, i) => bare(word) !== bare(y[i]));
  return (
    x
      .slice(0, n < 0 ? x.length : n)
      .join(" ")
      .replace(/[\s:,–-]+$/, "")
      // "Sunway Sitges 2026: Group" of its Group A and Group B, "… (Italian" of a name cut in a
      // bracket: the end that says nothing by itself goes.
      .replace(/\s*\([^)]*$/, "")
      .replace(/:\s*(?:Group|Open|Stage|Section|Division|Boards?|Under|Round)$/i, "")
  );
}

/** A name without its year, which is the calendar's own. */
const yearless = (s: string) => s.replace(/\s+20\d\d(?:[/-]\d{2,4})?$/, "");

interface Asked {
  atlas: Atlas;
  own: Own;
  times: Times;
  /** "2026-11" */
  month: string;
  /** The matches the choice of what to show leaves. */
  wanted: Match[];
  game?: string;
  mineOnly: boolean;
}

/**
 * What a month holds: each of its days with its matches, and the events that run through it,
 * each to be drawn as one bar over its days.
 */
export function monthHolds(asked: Asked): { facts: Map<string, DayFacts>; spans: EventSpan[] } {
  const { month, times, wanted } = asked;
  // The month and the ends of its neighbours that the grid shows.
  const middle = `${month}-15`;
  const [from, to] = [addDays(middle, -24), addDays(middle, 24)];
  const facts = new Map<string, DayFacts>();
  const daysOf = new Map<string, Set<string>>();
  for (const m of wanted) {
    const k = times.dayKey(m.scheduledAt);
    if (k < from || k > to) continue;
    daysOf.set(m.tournamentId, (daysOf.get(m.tournamentId) ?? new Set()).add(k));
    const d = facts.get(k) ?? { n: 0, own: [], mine: false };
    d.n += 1;
    d.mine ||= asked.own.yours(m);
    for (const { competitorId: id } of m.sides)
      if (id && asked.atlas.followsCompetitor(id) && !d.own.includes(id)) d.own.push(id);
    facts.set(k, d);
  }
  return { facts, spans: spansOf(asked, from, to, daysOf) };
}

/** The events from one day to another, a festival's sections (Masters, Swiss, Juniors) as one. */
function spansOf(
  { atlas, own: theirs, game, mineOnly }: Asked,
  from: string,
  to: string,
  daysOf: ReadonlyMap<string, ReadonlySet<string>>,
): EventSpan[] {
  const families = new Map<string, EventSpan & { weight: number; parts: string[] }>();
  for (const t of atlas.world.tournaments) {
    if (game && t.discipline !== game) continue;
    if (t.end < from || t.start > to) continue;
    const own = theirs.follows(t);
    // Following: only the events the viewer follows. Where their teams play is on the days.
    if (mineOnly && !own) continue;
    // A league of months does not fill the month with its bar: in each week it is drawn from
    // its first match day there to its last. In every game at once only the top ones are.
    const long = dayNumber(t.end) - dayNumber(t.start) > 45;
    if (long && !own && !game && !isTopEvent(atlas, t)) continue;
    const days = long ? [...(daysOf.get(t.id) ?? [])].sort() : undefined;
    if (days && !days.length) continue;
    const { head, part = "" } = nameParts(t);
    const name = yearless(head);
    const short = yearless(t.short);
    const weight = prominence(atlas, t);
    // Sections whose source gives no series still begin with the same words, on the same days:
    // "FIDE World Rapid and Blitz" for its Open, its Women and its juniors.
    const like = [...families].find(
      ([, s]) =>
        !days &&
        !s.days &&
        s.t.discipline === t.discipline &&
        s.start <= t.end &&
        t.start <= s.end &&
        (s.name === name || commonWords(s.name, name).split(" ").length >= 3),
    );
    const same = `${t.discipline}|${name}`;
    const k = like?.[0] ?? (families.has(same) ? `${same}|${t.start}` : same);
    const had = families.get(k);
    if (!had) {
      const { start, end } = t;
      families.set(k, { t, name, short, start, end, own, weight, parts: [part], days });
      continue;
    }
    had.name = yearless(commonWords(had.name, name)) || had.name;
    had.parts.push(part);
    if (t.start < had.start) had.start = t.start;
    if (t.end > had.end) had.end = t.end;
    if (weight > had.weight) Object.assign(had, { t, weight, short });
    had.own ||= own;
  }
  // An event of one day is that day's matches, which the day counts: a bar as wide as one day
  // has no room for its name. The big ones keep theirs, as do the sections of a longer festival.
  const all = [...families.values()].filter(
    (s) => s.own || s.start !== s.end || isTopEvent(atlas, s.t),
  );
  // Two bars of one name are told apart by what their sections share: "Rapid" and "Blitz".
  for (const s of all)
    if (all.some((o) => o !== s && o.name === s.name))
      s.part = s.parts.reduce(commonWords) || undefined;
  return all.sort(
    (x, y) =>
      Number(y.own) - Number(x.own) ||
      Number(!!x.days) - Number(!!y.days) ||
      y.weight - x.weight ||
      x.start.localeCompare(y.start),
  );
}
