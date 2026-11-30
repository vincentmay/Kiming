import { type Atlas, type DisciplineId, type Match, winnerOf } from "@bearing/domain";
import { useMemo } from "react";
import { withheldOf } from "../lib/later";
import { type Rated } from "@bearing/domain/rating";
import {
  groupName,
  isRated,
  useGroupRatings,
  useLeagueNames,
  useStrengthHistories,
  useTopRatings,
} from "../lib/ratings";
import { useArchived } from "../lib/world";
import type { Board } from "./board";

/**
 * The ranking systems of a game, side by side: Kiming's own rating wherever Kiming rates the
 * game, and beside it the one somebody else keeps (Valve's ranking for Counter-Strike, FIDE's
 * ratings for chess). Every system is reduced to the same places, so that the screens draw them
 * all alike and need to know nothing about how any of them is worked out.
 */

/** Kiming's own, or the one the game's makers or governing body keep. */
export type SystemId = "kiming" | "official";

export interface Place {
  /** The team or player, or "" for one Kiming does not know (`name` then says who). */
  id: string;
  name: string;
  rank: number;
  /** The rating or the points. */
  value: number;
  /** How far the rating may be off, either way, where the system says. */
  deviation?: number;
  /** Places gained since the system's last update, where it says. */
  change?: number;
  /** Series the rating is built on. */
  series?: number;
  /** When the team last finished a series, in milliseconds. */
  lastPlayed?: number;
  /** A word about who it is: a chess title. */
  note?: string;
  /** Kiming's: the group its strength is measured against (`tier:a`, `ps-league-293`), and its
   * name for a tag ("Tier A", "LCK"). */
  league?: string;
  leagueName?: string;
  /** Kiming's: the rating week by week over the last half year, oldest first. */
  trend?: number[];
}

export interface System {
  id: SystemId;
  /** Short, for a tab: "Kiming rating", "Valve ranking". */
  tab: string;
  /** In full, for the page's title: "Valve world ranking". */
  title: string;
  /** What it is, in a line, where its name does not say. */
  about?: string;
  /** The day the system was last updated, where it says (YYYY-MM-DD). */
  day?: string;
  /** Ratings are figures; points are counted. */
  unit: "rating" | "points";
  /** Whether the system says how places moved. */
  moves: boolean;
  places: Place[];
}

/** What Kiming's own table is called wherever it is offered. */
export const KIMING_RATING = "Kiming rating";
/** And what it is, in a line (RATINGS.md §10.4). */
export const KIMING_ABOUT = "Kiming's own estimate from every map played, updated daily";

const NONE: string[] = [];
const DAY_AT_END = /\s*·?\s*(\d{4}-\d{2}-\d{2})$/;

/** Chess players Kiming knows with a FIDE rating, the strongest first. */
function fidePlaces(atlas: Atlas, game: string): Place[] {
  if (game !== "chess") return [];
  const rated = atlas.world.competitors.flatMap((c) =>
    c.kind === "player" && c.discipline === "chess" && c.rating?.system === "FIDE"
      ? [{ c, value: c.rating.value }]
      : [],
  );
  rated.sort((a, b) => b.value - a.value || a.c.handle.localeCompare(b.c.handle));
  let rank = 0;
  return rated.slice(0, 100).map(({ c, value }, i) => {
    // Equal ratings share a place, as in any rating list.
    if (i === 0 || rated[i - 1]!.value !== value) rank = i + 1;
    return { id: c.id, name: c.name ?? c.handle, rank, value, note: c.title };
  });
}

/** Whether a game has any ranking to show at all. */
export function hasRanking(atlas: Atlas, game: string): boolean {
  return (
    isRated(game) ||
    atlas.world.rankings.some((r) => r.discipline === game && r.entries.length > 0) ||
    (game === "chess" &&
      atlas.world.competitors.some((c) => c.kind === "player" && c.rating?.system === "FIDE"))
  );
}

/** Who keeps a game's rankings, in a word each, Kiming first: "Kiming · Valve". */
export function keepersOf(atlas: Atlas, game: string): string {
  const theirs = atlas.world.rankings.find((r) => r.discipline === game && r.entries.length);
  return [
    isRated(game) ? "Kiming" : undefined,
    theirs ? theirs.title.replace(DAY_AT_END, "").split(" ")[0] : undefined,
    game === "chess" && fidePlaces(atlas, game).length ? "FIDE" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * What a place in the ranking somebody else keeps for a game is called on a top card: by its
 * keeper ("Valve ranking"), so that it is never taken for Kiming's own.
 */
export function rankingLabel(atlas: Atlas, game: string): string {
  const theirs = atlas.world.rankings.find((r) => r.discipline === game && r.entries.length);
  const keeper = theirs?.title.replace(DAY_AT_END, "").split(" ")[0];
  return keeper ? `${keeper} ranking` : "Ranking";
}

/** The games that have a ranking, in the order the games are listed. */
export function rankedGames(atlas: Atlas): DisciplineId[] {
  return atlas.world.disciplines.map((d) => d.id).filter((id) => hasRanking(atlas, id));
}

/**
 * A game's systems, Kiming's first, and the board to draw them with: Kiming rates teams the
 * screens have not read, whose marks and pages are looked up here. `waiting` while Kiming's
 * ratings are on their way. With `league`, Kiming's table is that group's teams alone.
 */
export function useSystems(
  own: Board,
  game: string,
  league?: string,
): { systems: System[]; board: Board; waiting: boolean } {
  const best = useTopRatings(game);
  const group = useGroupRatings(game, league);
  const top: Rated[] | undefined = league ? group : best;
  const ids = useMemo(() => top?.map((r) => r.team) ?? NONE, [top]);
  const archived = useArchived(own.atlas, NONE, ids);
  const trends = useStrengthHistories(ids, own.now);
  const names = useLeagueNames(game);
  const atlas = archived.atlas;
  const board = useMemo(() => ({ ...own, atlas }), [own, atlas]);
  const systems = useMemo(() => {
    const out: System[] = [];
    if (top?.length)
      out.push({
        id: "kiming",
        tab: KIMING_RATING,
        title: KIMING_RATING,
        about: KIMING_ABOUT,
        unit: "rating",
        moves: false,
        places: top.map((r, i) => ({
          id: r.team,
          name: r.name,
          rank: r.rank ?? i + 1,
          value: r.rating,
          deviation: r.deviation,
          series: r.series,
          lastPlayed: r.lastPlayed,
          league: r.league,
          leagueName: r.league ? groupName(r.league, names.get(r.league)) : undefined,
          trend: trends.get(r.team)?.map((p) => p.rating),
        })),
      });
    const theirs = atlas.world.rankings.find((r) => r.discipline === game && r.entries.length);
    if (theirs) {
      const title = theirs.title.replace(DAY_AT_END, "");
      out.push({
        id: "official",
        tab: title.replace(/\s*world\s*/i, " "),
        title,
        day: DAY_AT_END.exec(theirs.title)?.[1],
        unit: "points",
        moves: theirs.entries.some((e) => e.change),
        places: theirs.entries.map((e, i) => ({
          id: e.competitorId,
          name: e.name ?? "",
          rank: e.rank ?? i + 1,
          value: e.points,
          change: e.change,
        })),
      });
    }
    const fide = fidePlaces(atlas, game);
    if (fide.length)
      out.push({
        id: "official",
        tab: "FIDE rating",
        title: "FIDE rating",
        unit: "rating",
        moves: false,
        places: fide,
      });
    return out;
  }, [top, atlas, game, trends, names]);
  return { systems, board, waiting: isRated(game) && top === undefined };
}

/** One team's or player's results over a stretch: wins, draws, losses, the latest first. */
export interface Form {
  id: string;
  wins: number;
  draws: number;
  losses: number;
  /** The latest results first, ten at most. */
  recent: ("W" | "D" | "L")[];
}

/**
 * Who won most in a game lately, from the finished matches at hand. Results kept to watch later
 * are left out, and so is anyone with such a result: a tally would tell what the scores hide.
 */
export function formLeaders(atlas: Atlas, game: string, since: number, least = 3): Form[] {
  const events = new Set(
    atlas.world.tournaments.filter((t) => t.discipline === game).map((t) => t.id),
  );
  const withheld = withheldOf(atlas);
  const hidden = new Set<string>(withheld);
  const done: Match[] = [];
  for (const m of atlas.world.matches) {
    if (!events.has(m.tournamentId) || m.sides.length !== 2) continue;
    if (Date.parse(m.scheduledAt) < since) continue;
    if (m.veiled) {
      for (const s of m.sides) if (s.competitorId) hidden.add(s.competitorId);
      continue;
    }
    if (m.status === "finished") done.push(m);
  }
  done.sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const table = new Map<string, Form>();
  for (const m of done) {
    const won = winnerOf(m);
    if (won === undefined) continue;
    m.sides.forEach((side, i) => {
      const id = side.competitorId;
      if (!id || hidden.has(id)) return;
      const row = table.get(id) ?? { id, wins: 0, draws: 0, losses: 0, recent: [] };
      const r = won === "draw" ? "D" : won === i ? "W" : "L";
      if (r === "W") row.wins++;
      else if (r === "D") row.draws++;
      else row.losses++;
      if (row.recent.length < 10) row.recent.push(r);
      table.set(id, row);
    });
  }
  const score = (f: Form) => f.wins + f.draws / 2;
  const played = (f: Form) => f.wins + f.draws + f.losses;
  return [...table.values()]
    .filter((f) => played(f) >= least)
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        score(b) / played(b) - score(a) / played(a) ||
        a.id.localeCompare(b.id),
    );
}
