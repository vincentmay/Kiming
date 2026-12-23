import { type Atlas, isTopEvent, type Match, type Tournament } from "@bearing/domain";
import { dayNumber, dayOf, familyOf, isSeason, undated } from "~/view/events";
import type { Listed } from "~/view/live";
import type { Times } from "~/view/time";
import { isStale } from "~/view/upcoming";
import type { Own } from "./own";

/** The day looked at, and the matches on it. */
export interface Day {
  /** "2026-11-15" */
  key: string;
  today: string;
  now: number;
  times: Times;
  atlas: Atlas;
  own: Own;
  /** In the order they start. */
  matches: Match[];
  byEvent: ReadonlyMap<string, Match[]>;
}

export function dayWith(day: Omit<Day, "byEvent">): Day {
  const byEvent = new Map<string, Match[]>();
  for (const m of day.matches)
    byEvent.set(m.tournamentId, [...(byEvent.get(m.tournamentId) ?? []), m]);
  return { ...day, byEvent };
}

/** The matches one list line holds: one match, or a whole round. */
export const held = (item: Listed): Match[] =>
  item.kind === "match" ? [item.match] : item.matches;

/** Still to be played: not one its source left open days ago. */
export const toCome = (m: Match, now: number) => m.status === "scheduled" && !isStale(m, now);

/** Where a few matches stand together: something live, something to come, or all over. */
const stateOf = (list: Match[], now: number): 0 | 1 | 2 =>
  list.some((m) => m.status === "live") ? 0 : list.some((m) => toCome(m, now)) ? 1 : 2;

/** Inside an event: what is live, then what is next, then what is over. */
export function inOrder(items: Listed[], now: number): Listed[] {
  return items
    .map((item, i) => ({ item, i, r: stateOf(held(item), now) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map((x) => x.item);
}

/** One event's matches of the day. */
export interface Block {
  t: Tournament;
  list: Match[];
  own: boolean;
  state: 0 | 1 | 2;
}

/**
 * The day's matches, event by event: what the viewer follows, then every event with something
 * live, then those with matches still to come, the next to start first, then what is over for
 * the day. Within each, My games and then the bigger events first.
 *
 * In full (`leads`) stands what the viewer follows, everything live, the top events still to
 * come, and on any day the first three. Every other event is one line.
 */
export function blocksOf(day: Day): { leads: Block[]; others: Block[] } {
  const { atlas, now, own } = day;
  const blocks = [...day.byEvent]
    .flatMap(([id, list]) => {
      const t = atlas.tournament(id);
      if (!t) return [];
      const next = list.find((m) => toCome(m, now))?.scheduledAt ?? "";
      const theirs = own.follows(t) || list.some(own.mine);
      return [{ t, list, own: theirs, state: stateOf(list, now), next }];
    })
    .sort(
      (x, y) =>
        Number(y.own) - Number(x.own) ||
        x.state - y.state ||
        own.gameRank(x.t) - own.gameRank(y.t) ||
        (x.state === 1 ? x.next.localeCompare(y.next) : 0) ||
        own.tier(x.t) - own.tier(y.t) ||
        x.list[0]!.scheduledAt.localeCompare(y.list[0]!.scheduledAt),
    );
  const full = (b: Block, i: number) =>
    b.own ||
    b.state === 0 ||
    (b.state === 1 && own.gameRank(b.t) < 2 && isTopEvent(atlas, b.t)) ||
    i < 3 ||
    // A day gone by is looked at for its results: only the events of many matches fold.
    (day.key < day.today && i < 10 && b.list.length <= 8);
  return { leads: blocks.filter(full), others: blocks.filter((b, i) => !full(b, i)) };
}

/** What the events that take one line are called together. */
export const othersSaid = (day: Day, leads: Block[], others: Block[]) =>
  !leads.length
    ? "Events"
    : day.key === day.today && others.every((b) => b.state === 2)
      ? "Already played today"
      : "More events";

/**
 * The events with nothing on this day, which no block leads to (`shown`): those running, and
 * those about to begin. The events that play today are under their own names above.
 */
export function nearbyOf(day: Day, game: string | undefined, mineOnly: boolean) {
  const { key, own } = day;
  const shown = day.atlas.world.tournaments.filter(
    (t) =>
      !day.byEvent.has(t.id) &&
      (!game || t.discipline === game) &&
      // Following: only the events the viewer follows themselves.
      (!mineOnly || own.follows(t)),
  );
  const running = shown
    .filter((t) => t.start <= key && key <= t.end)
    .sort((x, y) => own.tier(x) - own.tier(y) || x.start.localeCompare(y.start));
  const under = new Set(running.map(familyOf));
  const soon = shown
    // A section still to begin of a festival already running is part of that line.
    .filter((t) => t.start > key && dayNumber(t.start) - dayNumber(key) <= 7)
    .filter((t) => !under.has(familyOf(t)))
    .sort((x, y) => own.tier(x) - own.tier(y) || x.start.localeCompare(y.start))
    // Of a cup held every day only the next one.
    .filter((t, i, all) => {
      const name = undated(t.name);
      return name === t.name || all.findIndex((o) => undated(o.name) === name) === i;
    })
    .slice(0, 8)
    .sort((x, y) => x.start.localeCompare(y.start));
  return { shown, running, soon };
}

/** Where an event stands on the day: its stage, and which of its days this is. */
export function standingOn(day: Day, t: Tournament): string[] {
  const { key, now, times } = day;
  // Of stages that share a day (a cup's qualifier and its finals), the one being played, or
  // else the next to be.
  const list = day.byEvent.get(t.id) ?? [];
  const at =
    list.find((m) => m.status === "live") ?? list.find((m) => toCome(m, now)) ?? list.at(-1);
  const stage =
    t.stages.find((s) => s.id === at?.stageId) ??
    t.stages.find((s) => s.start <= key && key <= s.end);
  return [stage && t.stages.length > 1 ? stage.name : undefined, dayOf(t, key, times)].filter(
    (x): x is string => !!x,
  );
}

/**
 * Whether an event of days runs on a day without a match on it: its times are still to come. A
 * league of months simply does not play every day, and one with matches on a later day rests.
 */
export const isUntimed = (day: Day, running: Tournament[]) =>
  !day.matches.length &&
  day.key >= day.today &&
  running.some(
    (t) =>
      !isSeason(t) &&
      !day.atlas.matchesOf(t.id).some((m) => day.times.dayKey(m.scheduledAt) > day.key),
  );
