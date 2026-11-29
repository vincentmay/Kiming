import type { DisciplineId, Match, Tournament } from "./model.ts";
import { gameScore } from "./form.ts";

/**
 * A player's whole career, as far as a source has it: every team with its dated days and the
 * role played (`CareerSpan`), and every event played with what the player did there
 * (`CareerEvent`), put together into seasons (`seasonsOf`). Nothing here fetches anything.
 *
 * For League the source is Leaguepedia, which has every professional career back to 2011
 * (`sources/leaguepedia-career.ts`). For the other games Kiming has no source of careers; the
 * events a player played in the matches Kiming keeps are the whole of what is known
 * (`ownEvents`), and a page must not present them as a whole career.
 */

/** One stretch of a player in a team, as a source dates it. */
export interface CareerSpan {
  /** Kiming's id for the team, where Kiming has the team. */
  team?: string;
  /** The team's name as the source writes it: its latest name within the stretch. */
  teamName: string;
  /**
   * The team's earlier names within the stretch, oldest first, where the team was renamed while
   * the player was in it (Suning, then Weibo Gaming): one stretch, not a move.
   */
  names?: string[];
  /** The role the player joined in: "Top", "Mid", "Head Coach". */
  role?: string;
  /** A role off the stage: coach, analyst, manager, streamer. */
  staff?: boolean;
  /** The day the player joined and left, as the source dates them. */
  from?: string;
  to?: string;
  /** The source says the player is in the team now. */
  current?: boolean;
  /** The standing the player joined with, where it is not a plain place in the team: "inactive", "sub", "loan". */
  status?: string;
  /** Where the player went next, by the source's name for the team. */
  next?: string;
}

/** One event a player played for one team, and what they did there. */
export interface CareerEvent {
  /** `<source's event>|<team name>`. */
  key: string;
  /** The source's own name for the event's page ("LCK/2026 Season/Season Playoffs"), or Kiming's event id. */
  page: string;
  /** The event's name to show ("LCK 2026 Season Playoffs"). */
  name: string;
  /** The season it belongs to: the year, as the source counts it. */
  year: string;
  /**
   * How the source ranks the event: Leaguepedia's "Primary" (a region's top league or an
   * international event), "Secondary", "Showmatch"; Kiming's tier letter for its own events.
   */
  level?: string;
  /** An event between regions (MSI, Worlds), as the source marks it. */
  international?: boolean;
  /** Kiming's event, where the event is one of Kiming's. */
  event?: string;
  team?: string;
  teamName: string;
  role?: string;
  /** The first and last day the player played at the event (UTC). */
  first?: string;
  last?: string;
  /** Games played, and won. Absent where the source lists the player at the event but has no games of theirs. */
  games?: number;
  wins?: number;
  kills?: number;
  deaths?: number;
  assists?: number;
  /** League: the team's kills in the player's games, for the share of them the player took part in. */
  teamKills?: number;
  /** League: minions, gold and damage to champions summed over the games that record them. */
  cs?: number;
  gold?: number;
  damage?: number;
  /** Games that recorded damage, which older games do not. */
  damageGames?: number;
  /** Counter-Strike: the source's own rating of the player, averaged over the games that have one. */
  sourceRating?: number;
  /** Kiming's rating of the player's games at the event (`form.ts`), where it has their lines. */
  rating?: number;
  /** The team's final place: "1st", "3rd–4th"; and the number to sort by. */
  place?: string;
  rank?: number;
  src: "leaguepedia" | "kiming";
}

/** One season of a career: the year's events, teams, roles and totals. */
export interface SeasonLine {
  year: string;
  /** The teams of the year, in the order first played for. */
  teams: { team?: string; teamName: string }[];
  roles: string[];
  /** The year's events, the earliest first. */
  events: CareerEvent[];
  /** Totals over the events that have games. */
  games: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
  /** (kills + assists) / deaths, deaths counted as at least one. Absent without games. */
  kda?: number;
  /** League: the share of the team's kills the player took part in, over games that record both. */
  killShare?: number;
  /** League: per game, over the games that record them. */
  csPerGame?: number;
  goldPerGame?: number;
  damagePerGame?: number;
  /** Kiming's rating over the year's games, weighted by games, where it has the lines. */
  rating?: number;
  /**
   * The best final place of the year: a title in a top league or above first, then the most
   * important events ("Primary", and of those the events between regions), then the better
   * place, then the later event.
   */
  best?: { place: string; rank: number; name: string; event?: string };
}

/** Roles played on the stage, by every game's own words; any other role is staff. */
const ON_STAGE = new Set([
  "top",
  "jungle",
  "mid",
  "bot",
  "ad carry",
  "adc",
  "support",
  "awper",
  "rifler",
  "in-game leader",
  "igl",
  "entry",
  "lurker",
  "player",
  "sub",
  "substitute",
]);

/** Whether a role is one off the stage: a coach, an analyst, a manager. */
export function isStaff(role: string | undefined): boolean {
  return !!role && !ON_STAGE.has(role.toLowerCase().trim());
}

const DAY = 86_400_000;
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);

/**
 * A team renamed while the player was in it is one stretch, not two: where one stretch ends on
 * the day (give or take three days) the next begins, and the source records the first team
 * renamed to the second around then, the two are one, under the later name.
 */
export function joinRenamed(
  spans: CareerSpan[],
  renames: { from: string; to: string; date: string }[],
): CareerSpan[] {
  const sorted = [...spans].sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
  const key = (name: string) => name.toLowerCase().trim();
  const renamed = (a: string, b: string, day: string) =>
    renames.some(
      (r) =>
        key(r.from) === key(a) &&
        key(r.to) === key(b) &&
        Math.abs(ms(r.date.slice(0, 10)) - ms(day)) <= 7 * DAY,
    );
  const out: CareerSpan[] = [];
  for (const span of sorted) {
    const prev = out.at(-1);
    const touching =
      prev?.to &&
      span.from &&
      Math.abs(ms(span.from) - ms(prev.to)) <= 3 * DAY &&
      renamed(prev.teamName, span.teamName, span.from);
    if (!prev || !touching) {
      out.push({ ...span });
      continue;
    }
    out[out.length - 1] = {
      ...prev,
      ...span,
      team: span.team ?? prev.team,
      names: [...(prev.names ?? []), prev.teamName],
      from: prev.from,
      role: span.role ?? prev.role,
      staff: span.staff ?? prev.staff,
      status: prev.status,
    };
  }
  return out;
}

/** A career's stretches, the latest first, the one going on before all. */
export function spansByDate(spans: CareerSpan[]): CareerSpan[] {
  return [...spans].sort(
    (a, b) =>
      Number(!!b.current) - Number(!!a.current) ||
      (b.from ?? "").localeCompare(a.from ?? "") ||
      (b.to ?? "").localeCompare(a.to ?? ""),
  );
}

const add = (a: number | undefined, b: number | undefined) =>
  a === undefined ? b : b === undefined ? a : a + b;
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** How much an event counts for the best place of a season: the top leagues and internationals first. */
const LEVEL: Record<string, number> = { primary: 0, s: 0, a: 1, secondary: 2, b: 2, c: 3 };
const weight = (e: CareerEvent) =>
  (LEVEL[e.level?.toLowerCase() ?? ""] ?? 4) - (e.international ? 0.5 : 0);
const title = (e: CareerEvent) => e.rank === 1 && weight(e) <= 1;

/**
 * A career by season: the events of each year with their totals, the latest year first. The
 * totals count only events that have games of the player; an event the source lists the
 * player at without games (a substitute who never came on) counts for teams and places alone.
 */
export function seasonsOf(events: CareerEvent[]): SeasonLine[] {
  const years = new Map<string, CareerEvent[]>();
  for (const e of events) years.set(e.year, [...(years.get(e.year) ?? []), e]);
  const out: SeasonLine[] = [];
  for (const [year, list] of years) {
    const sorted = [...list].sort(
      (a, b) =>
        (a.first ?? a.last ?? "").localeCompare(b.first ?? b.last ?? "") ||
        a.key.localeCompare(b.key),
    );
    const teams: SeasonLine["teams"] = [];
    const roles: string[] = [];
    for (const e of sorted) {
      if (!teams.some((t) => t.teamName === e.teamName))
        teams.push({ ...(e.team && { team: e.team }), teamName: e.teamName });
      if (e.role && !roles.includes(e.role)) roles.push(e.role);
    }
    const played = sorted.filter((e) => (e.games ?? 0) > 0);
    const sum = (f: (e: CareerEvent) => number | undefined) =>
      played.reduce<number | undefined>((s, e) => add(s, f(e)), undefined);
    const games = sum((e) => e.games) ?? 0;
    const kills = sum((e) => e.kills) ?? 0;
    const deaths = sum((e) => e.deaths) ?? 0;
    const assists = sum((e) => e.assists) ?? 0;
    // Shares and averages only over the events that record what is shared or averaged.
    const shared = played.filter((e) => e.teamKills);
    const teamKills = shared.reduce((s, e) => s + e.teamKills!, 0);
    const takenPart = shared.reduce((s, e) => s + (e.kills ?? 0) + (e.assists ?? 0), 0);
    const per = (f: (e: CareerEvent) => number | undefined, n: (e: CareerEvent) => number) => {
      const withIt = played.filter((e) => f(e) !== undefined && n(e) > 0);
      const count = withIt.reduce((s, e) => s + n(e), 0);
      return count ? round(withIt.reduce((s, e) => s + f(e)!, 0) / count, 1) : undefined;
    };
    const rated = played.filter((e) => e.rating !== undefined);
    const ratedGames = rated.reduce((s, e) => s + (e.games ?? 0), 0);
    const placed = sorted
      .filter((e) => e.rank !== undefined && e.place)
      .sort(
        (a, b) =>
          // A title in a top league or above leads the year: winning the LPL says more than a
          // fourth place at MSI.
          Number(!title(a)) - Number(!title(b)) ||
          weight(a) - weight(b) ||
          a.rank! - b.rank! ||
          // Of two equal places, the later: a season's title after its league's.
          (b.last ?? b.first ?? "").localeCompare(a.last ?? a.first ?? ""),
      );
    const best = placed[0];
    out.push({
      year,
      teams,
      roles,
      events: sorted,
      games,
      wins: sum((e) => e.wins) ?? 0,
      kills,
      deaths,
      assists,
      ...(games > 0 && { kda: round((kills + assists) / Math.max(1, deaths)) }),
      ...(teamKills > 0 && { killShare: round(takenPart / teamKills, 3) }),
      ...optional(
        "csPerGame",
        per(
          (e) => e.cs,
          (e) => e.games ?? 0,
        ),
      ),
      ...optional(
        "goldPerGame",
        per(
          (e) => e.gold,
          (e) => e.games ?? 0,
        ),
      ),
      ...optional(
        "damagePerGame",
        per(
          (e) => e.damage,
          (e) => e.damageGames ?? 0,
        ),
      ),
      ...(ratedGames > 0 && {
        rating: round(rated.reduce((s, e) => s + e.rating! * (e.games ?? 0), 0) / ratedGames),
      }),
      ...(best && {
        best: {
          place: best.place!,
          rank: best.rank!,
          name: best.name,
          ...(best.event && { event: best.event }),
        },
      }),
    });
  }
  return out.sort((a, b) => b.year.localeCompare(a.year));
}

function optional<K extends string>(key: K, value: number | undefined): { [P in K]?: number } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: number };
}

/**
 * The events a player played in the matches Kiming keeps, from their lines: one per event and
 * team, with games, wins, kills, deaths and assists, Kiming's rating of their games, and the
 * team's final place where the event has it. For games with no source of careers this is all
 * that is known, and only as far back as Kiming's matches go.
 */
export function ownEvents(
  matches: Match[],
  tournaments: Pick<Tournament, "id" | "name" | "start" | "tier" | "placements" | "discipline">[],
  playerId: string,
): CareerEvent[] {
  const byId = new Map(tournaments.map((t) => [t.id, t]));
  const out = new Map<string, CareerEvent & { scores: number[]; given: number[] }>();
  for (const m of matches) {
    if (m.status !== "finished" && m.status !== "live") continue;
    const t = byId.get(m.tournamentId);
    for (const g of m.games) {
      const line = g.lines?.find((l) => l.playerId === playerId);
      if (!line || g.status !== "finished") continue;
      const teamId = m.sides[line.side]?.competitorId ?? undefined;
      const key = `${m.tournamentId}|${teamId ?? line.side}`;
      const day = m.scheduledAt.slice(0, 10);
      const e = out.get(key) ?? {
        key,
        page: m.tournamentId,
        name: t?.name ?? m.tournamentId,
        year: (t?.start ?? day).slice(0, 4),
        ...(t?.tier && { level: t.tier }),
        event: m.tournamentId,
        ...(teamId && { team: teamId }),
        teamName: teamId ?? "",
        first: day,
        last: day,
        games: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        src: "kiming" as const,
        scores: [],
        given: [],
      };
      if (line.role && !e.role) e.role = line.role;
      e.first = e.first! < day ? e.first : day;
      e.last = e.last! > day ? e.last : day;
      e.games! += 1;
      if (g.winner === line.side) e.wins! += 1;
      e.kills! += line.kills;
      e.deaths! += line.deaths;
      e.assists! += line.assists;
      if (line.rating !== undefined) e.given.push(line.rating);
      const score = gameScore(g, line, t?.discipline ?? disciplineOf(m));
      if (score !== undefined) e.scores.push(score);
      out.set(key, e);
    }
  }
  const mean = (xs: number[]) => round(xs.reduce((s, x) => s + x, 0) / xs.length);
  return [...out.values()].map(({ scores, given, ...e }) => {
    const place = e.team
      ? byId.get(e.page)?.placements?.find((p) => p.competitorIds.includes(e.team!))
      : undefined;
    return {
      ...e,
      ...(given.length && { sourceRating: mean(given) }),
      ...(scores.length && { rating: mean(scores) }),
      ...(place && { place: place.place, rank: place.rank }),
    };
  });
}

/** The game of a match where its event is not at hand, from the shape of its lines. */
function disciplineOf(m: Match): DisciplineId {
  const lines = m.games.flatMap((g) => g.lines ?? []);
  if (lines.some((l) => l.champion || l.cs !== undefined)) return "lol";
  if (lines.some((l) => l.goals !== undefined)) return "rocket-league";
  return "cs2";
}

/** One player of a team at one event, as the event's own games show them. */
export interface EventPlayer {
  /** Kiming's id, where it knows the player; otherwise the source's name in `handle`. */
  playerId?: string;
  handle?: string;
  role?: string;
  /** Games of the event the player played for the team. */
  games: number;
}

/**
 * Who played for a team at an event, from the lines of the event's games: each player with the
 * games they played, the most first. This is who actually played, not who was entered; an
 * event whose games have no lines says nothing here, and its entered line-up is what the event's
 * roster rows hold (`rosters.event` in the backend).
 */
export function playedFor(matches: Match[], teamId: string): EventPlayer[] {
  const out = new Map<string, EventPlayer>();
  for (const m of matches) {
    const side = m.sides.findIndex((s) => s.competitorId === teamId);
    if (side < 0) continue;
    for (const g of m.games) {
      for (const l of g.lines ?? []) {
        if (l.side !== side) continue;
        const key = l.playerId || `@${(l.handle ?? "").toLowerCase()}`;
        if (key === "@") continue;
        const p = out.get(key) ?? {
          ...(l.playerId ? { playerId: l.playerId } : {}),
          ...(l.handle && { handle: l.handle }),
          games: 0,
        };
        p.games += 1;
        if (l.role && !p.role) p.role = l.role;
        out.set(key, p);
      }
    }
  }
  return [...out.values()].sort(
    (a, b) => b.games - a.games || (a.handle ?? "").localeCompare(b.handle ?? ""),
  );
}
