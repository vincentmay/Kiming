import {
  type Atlas,
  champion,
  type EventRead,
  type Match,
  type Round,
  type Tournament,
  tournamentStatus,
} from "@bearing/domain";
import type { StepRule } from "@bearing/domain/seasons";
import type { Board } from "~/view/board";
import { boardOf } from "~/view/live";
import { keepsResults } from "~/view/match";
import { byWeek } from "./past";
import { placesOf } from "./places";

/** How many matches to come are listed before the rest is asked for. */
export const NEXT = 4;

/**
 * An event that is a whole season calls its parts what the season calls them ("Rounds 3–4"),
 * where it has a name of its own for each.
 */
export function namedBySeason(
  read: EventRead | undefined,
  ruleOf: (stageId: string | undefined) => StepRule | undefined,
): EventRead | undefined {
  if (!read || read.steps.length < 2) return read;
  const names = read.steps.map((s) => ruleOf(s.pools[0]?.stage.id)?.name ?? "");
  if (!names.every(Boolean) || new Set(names).size !== names.length) return read;
  return { ...read, steps: read.steps.map((s, i) => ({ ...s, name: names[i]! })) };
}

/**
 * The event as one. An event its source keeps in several parts is one event here: its name, its
 * dates, its field, its matches, and whether it is on.
 */
export function wholeOf(board: Board, t: Tournament, event: EventRead | undefined) {
  const { atlas, now, times } = board;
  const steps = event?.steps ?? [];
  const pools = steps.flatMap((s) => s.pools);
  const several = new Set(pools.map((p) => p.tournament.id)).size > 1;
  // Several competitions side by side: the event's own name over them, each part's on its pick.
  const sections = event && event.sections.length > 1 ? event.sections : [];
  const matches = several
    ? [...new Map(pools.flatMap((p) => p.matches).map((m) => [m.id, m])).values()]
    : atlas.matchesOf(t.id);
  const allDone = steps.every((s) => s.state === "done");
  const status = !several
    ? tournamentStatus(atlas, t, now)
    : allDone
      ? "completed"
      : steps.every((s) => s.state === "later")
        ? "upcoming"
        : "live";
  // An event that is over has nothing on now or next: a game its source still calls "being
  // played" or "to come" then is one whose end it never told. Its stages say so, as they know
  // of a game moved past the last day; its days only where it has no stage read.
  const over = steps.length ? allDone : status === "completed";
  const end = several ? latest(steps.map((s) => s.end))! : t.end;
  // Once it is over, the viewer's own day of the last match: a source may give the day after.
  const lastPlayed = over
    ? latest(matches.filter((m) => m.status === "finished").map((m) => times.dayKey(m.scheduledAt)))
    : undefined;
  const places = placesOf(t, event);
  const entrants = several ? [...new Set(pools.flatMap((p) => p.field))] : t.participantIds;
  // The stage to open on: the one still being played.
  const playing = steps.findIndex((s) => s.state !== "done");
  return {
    t,
    event,
    steps,
    pools,
    sections,
    matches,
    status,
    over,
    end,
    lastDay: lastPlayed && lastPlayed < end ? lastPlayed : end,
    start: several ? earliest(steps.map((s) => s.start))! : t.start,
    name: sections.length ? (t.series ?? t.name) : several && event ? event.name : t.name,
    opensAt: several ? (event?.at ?? 0) : playing < 0 ? steps.length - 1 : playing,
    places,
    winner: champion(t) ?? places.find((p) => p.rank === 1 && p.ids.length === 1)?.ids[0],
    entrants: entrants.filter((id) => atlas.competitor(id)),
    /** Results are kept hidden here. */
    kept: keepsResults(matches),
    live: over ? [] : liveOf(atlas, t, matches),
    next: over
      ? []
      : matches
          .filter((m) => m.status === "scheduled" && !m.withdrawn && !m.lapsed)
          .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
  };
}

export type Whole = ReturnType<typeof wholeOf>;
export type Step = Whole["steps"][number];

const earliest = (days: string[]) => days.sort()[0];
const latest = (days: string[]) => days.sort().at(-1);

/** What is on now: the viewer's own first, and of a round of many boards the first one leads. */
const liveOf = (atlas: Atlas, t: Tournament, matches: Match[]) =>
  matches
    .filter((m) => m.status === "live")
    .sort(
      (x, y) =>
        Number(atlas.isFollowed(y)) - Number(atlas.isFollowed(x)) ||
        (t.discipline === "chess" ? boardOf(atlas, x) - boardOf(atlas, y) : 0),
    );

/** Before the event the whole first round is to come, and is offered whole; while it runs, what
    comes next. A round of many boards (an open) is one line whatever its length, and whole. */
function comingOf(atlas: Atlas, { next, status }: Whole): Match[] {
  const first = next[0] ? atlas.roundOf(next[0])?.id : undefined;
  const opener = first ? next.filter((m) => atlas.roundOf(m)?.id === first) : [];
  return status === "upcoming" || opener.length > 6 ? opener : next.slice(0, NEXT);
}

/**
 * What is listed under the stage looked at: the matches on now and next, a round of many boards
 * as one line, and the rounds of a table that are played.
 */
export function listsOf(atlas: Atlas, now: number, whole: Whole, step: Step | undefined) {
  const { live, kept } = whole;
  const lead = live[0];
  const roundIn = (m: Match) => atlas.roundOf(m)?.id;
  // The match on the top card is not listed again under it, nor one with its time in the
  // drawing over the list.
  const drawn = new Set(
    (step?.pools ?? [])
      // With results kept hidden a table and its rounds stand as the rounds alone.
      .filter((p) => kept || ["tree", "records", "heats"].includes(p.shape))
      .flatMap((p) => p.matches.map((m) => m.id)),
  );
  const open = [...live, ...comingOf(atlas, whole)].filter((m) => !drawn.has(m.id));
  const roundMates = (m: Match) => {
    const id = roundIn(m);
    return id ? open.filter((o) => roundIn(o) === id).length : 0;
  };
  // A round of many boards is one line, which counts and opens to all of them, the one above too.
  const soon = open.filter((m) => m.id !== lead?.id || roundMates(m) > 2);
  // The round of a table that is being played stands whole: the table shows no pairings, and
  // its games already over would be in no list.
  const tables =
    !kept && step?.pools.length && step.pools.every((p) => p.shape === "table") ? step.pools : [];
  const roundsNow = tables.flatMap((p) =>
    p.stage.rounds.filter((r) => live.some((m) => r.matchIds.includes(m.id))),
  );
  soon.unshift(
    ...[...new Set(roundsNow.flatMap((r) => r.matchIds))]
      .flatMap((id) => atlas.match(id) ?? [])
      .filter((m) => !soon.some((s) => s.id === m.id)),
  );
  // What is over in it stands under what is still played.
  if (roundsNow.length)
    soon.sort((x, y) => Number(x.status === "finished") - Number(y.status === "finished"));
  const lines = new Map<string, Match[]>();
  for (const m of soon) {
    const key = roundIn(m) ?? m.id;
    lines.set(key, [...(lines.get(key) ?? []), m]);
  }
  return {
    lines: [...lines.values()],
    onNow: tables.length === 1 ? roundsNow[0] : undefined,
    past: pastOf(atlas, now, tables),
    unpaired: lines.size ? undefined : unpairedOf(whole, step),
  };
}

/** Between two rounds of a Swiss the next is known by its number alone. */
const unpairedOf = (
  { status, over, live, next }: Whole,
  step: Step | undefined,
): Round | undefined =>
  status === "live" && !over && !live.length && !next.length && step?.pools[0]?.matches.length
    ? step.pools[0].stage.rounds.find((r) => !r.matchIds.length)
    : undefined;

/**
 * A table's rounds that are played, latest first: the table shows results, not the pairings. Of
 * groups, each round of each: they are named with their group.
 */
function pastOf(atlas: Atlas, now: number, tables: Step["pools"]) {
  const several = tables.length > 1;
  return tables
    .flatMap((p) =>
      p.stage.rounds.flatMap((r) =>
        byWeek(
          r.matchIds.flatMap((id) => atlas.match(id) ?? []),
          now,
        ).map((matches) => ({
          matches,
          name: several ? `${p.name}, ${r.name.toLowerCase()}` : undefined,
        })),
      ),
    )
    .filter((x, i, all) => all.findIndex((y) => y.matches[0]?.id === x.matches[0]?.id) === i)
    .filter(({ matches: ms }) => ms.length > 1 && !ms.some((m) => m.status === "live"))
    .filter(({ matches: ms }) => ms.some((m) => m.status === "finished"))
    .reverse()
    .sort((x, y) =>
      several ? y.matches[0]!.scheduledAt.localeCompare(x.matches[0]!.scheduledAt) : 0,
    );
}
