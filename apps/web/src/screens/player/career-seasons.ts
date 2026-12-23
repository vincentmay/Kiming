import { type CareerEvent, type CareerSpan, seasonsOf, type SeasonLine } from "@bearing/domain";
import type { LeagueCareer } from "~/data/careers";

/** A season with the events whose results are kept back put in, by key, without their numbers. */
export type CareerSeason = SeasonLine & { kept: Set<string> };

/** Events of a season shown before the rest are asked for. */
export const SEASON_EVENTS = 5;

/** A count to show in a small cell: "13.4k" from 13,412. */
export function short(n: number): string {
  return n >= 10_000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));
}

/**
 * A League career by season, from Leaguepedia's events. While the viewer keeps results back,
 * the events that reach into the time of a match kept back (or into this year, where none is at
 * hand) count for nothing: their place, wins and numbers are left out, and the season's totals
 * and best place are those of the rest.
 */
export function careerSeasons(
  events: CareerEvent[],
  kept: (e: CareerEvent) => boolean,
): CareerSeason[] {
  const seasons: CareerSeason[] = seasonsOf(events.filter((e) => !kept(e))).map((s) => ({
    ...s,
    kept: new Set<string>(),
  }));
  for (const e of events.filter(kept)) {
    let s = seasons.find((x) => x.year === e.year);
    if (!s) {
      s = {
        year: e.year,
        teams: [],
        roles: [],
        events: [],
        games: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        kept: new Set(),
      };
      seasons.push(s);
    }
    s.kept.add(e.key);
    s.events = [...s.events, e].sort((a, b) =>
      (a.first ?? a.last ?? "").localeCompare(b.first ?? b.last ?? ""),
    );
    if (!s.teams.some((t) => t.teamName === e.teamName))
      s.teams = [...s.teams, { ...(e.team && { team: e.team }), teamName: e.teamName }];
  }
  return seasons.sort((a, b) => b.year.localeCompare(a.year));
}

type Places = { team: string; member?: unknown; moves: { kind: string; date: string }[] }[];

/** The day a team the player is no longer in announced that they left. */
export const leftOn = (places: Places, team: string | undefined) =>
  places
    .find((p) => p.team === team && !p.member)
    ?.moves.filter((m) => m.kind === "leave")
    .map((m) => m.date)
    .sort()
    .at(-1);

/** The career's pages run behind the news: a stretch still open there ends on the announced day. */
export function withLeaves(
  career: LeagueCareer | undefined,
  places: Places,
): LeagueCareer | undefined {
  if (!career) return undefined;
  return {
    ...career,
    spans: career.spans.map((s) => {
      const to = s.to ? undefined : leftOn(places, s.team);
      return to && to > (s.from ?? "") ? { ...s, to, current: false } : s;
    }),
  };
}

/** The stretch of a career a season's team belongs to, by Kiming's id or any of its names. */
export function spanOf(
  spans: CareerSpan[],
  team: { team?: string; teamName: string },
  year: string,
): CareerSpan | undefined {
  return spans.find(
    (s) =>
      ((team.team && s.team === team.team) ||
        s.teamName === team.teamName ||
        s.names?.includes(team.teamName)) &&
      (s.from ?? "0000") <= `${year}-12-31` &&
      (s.to ?? "9999") >= `${year}-01-01`,
  );
}

/**
 * The events of a season that matter most, in the order they were played: the best places
 * first, then the events between regions, then the most games.
 */
export function leading(events: CareerEvent[], kept: Set<string>): CareerEvent[] {
  if (events.length <= SEASON_EVENTS) return events;
  const top = new Set(
    [...events]
      .sort(
        (a, b) =>
          Number(kept.has(a.key)) - Number(kept.has(b.key)) ||
          (a.rank ?? 99) - (b.rank ?? 99) ||
          Number(!!b.international) - Number(!!a.international) ||
          (b.games ?? 0) - (a.games ?? 0),
      )
      .slice(0, SEASON_EVENTS)
      .map((e) => e.key),
  );
  return events.filter((e) => top.has(e.key));
}
