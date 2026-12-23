import { useMemo } from "react";
import type { Atlas, DisciplineId } from "@bearing/domain";
import { LISTED_DAYS } from "@bearing/domain/predict";
import { useFideTop } from "~/data/fide";
import { useChessLiveTop } from "~/data/live-rating";
import {
  isRated,
  isStrength,
  type TableRated,
  useGroupRatings,
  useLeagueNames,
  useRatingGroups,
  useRatings,
  useStrengthHistories,
  useTopRatings,
} from "~/data/ratings";
import { useArchived } from "~/data/world/archive";
import type { Board } from "~/view/board";
import { withheldOf } from "~/viewer/hidden-scores";
import { entrantsOf, FIDE_EVENTS_ABOUT, fidePlaces, fideSystems, liveSystems } from "./fide";
import { DAY_AT_END, KIMING_RATING, NONE, type System } from "./system";
import { DAY } from "@bearing/domain/days";

/** Where a team or player stands in its game's ranking, if it is in one. */
export function rankOf(atlas: Atlas, discipline: string, id: string): number | undefined {
  const entries = atlas.world.rankings.find((r) => r.discipline === discipline)?.entries ?? [];
  const at = entries.findIndex((e) => e.competitorId === id);
  return at < 0 ? undefined : (entries[at]!.rank ?? at + 1);
}

/** Whether a game has any ranking to show at all. */
function hasRanking(atlas: Atlas, game: string): boolean {
  return (
    isRated(game) ||
    atlas.world.rankings.some((r) => r.discipline === game && r.entries.length > 0) ||
    // FIDE's top list, read apart from the world (`useSystems`).
    game === "chess"
  );
}

/** What somebody else's points table counts, in a sentence, where Kiming can say. */
const OFFICIAL_ABOUT: Partial<Record<string, string>> = {
  cs2: "Valve's own ranking, which decides who is invited to the Majors: points for the results of the last six months.",
  trackmania:
    "Points from the season's official cups: the more and the higher a player finishes, the more points.",
};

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
 * `trends`: the weeks behind each rating also on the sample world, for a game's own page.
 * `shown`: how many of Kiming's places the page draws; only those, and the teams the viewer
 * follows, are looked up (their marks, pages and trends), however long the table. `limit`:
 * how much of Kiming's table is read at all (`useTopRatings`); all of it where not given.
 */
export function useSystems(
  own: Board,
  game: string,
  {
    league,
    among,
    shown,
    limit,
    trends: wanted = false,
  }: {
    league?: string;
    /** Only the teams of these leagues, numbered among themselves. */
    among?: ReadonlySet<string>;
    shown: number;
    limit?: number;
    trends?: boolean;
  },
): { systems: System[]; board: Board; waiting: boolean } {
  const best = useTopRatings(game, limit);
  const group = useGroupRatings(game, league);
  const top = useMemo((): TableRated[] | undefined => {
    if (league) return group;
    return among ? best?.filter((r) => r.league && among.has(r.league)) : best;
  }, [league, group, among, best]);
  const { atlas: seen } = own;
  // Teams known well but without a place are missing from the store's table without a word: the
  // usual teams of each league, those of the big events at hand (most games have no leagues) and
  // the viewer's own are asked for by name.
  const groups = useRatingGroups(game);
  const asked = useMemo(
    () =>
      limit !== undefined || !isRated(game)
        ? NONE
        : [
            ...(groups ?? []).filter((g) => !league || g.key === league).flatMap((g) => g.best),
            ...(league || game === "lol" ? NONE : entrantsOf(seen, game)),
            ...seen.world.follows.flatMap((x) =>
              x.kind === "team" && seen.team(x.id)?.discipline === game ? [x.id] : [],
            ),
          ],
    [groups, league, limit, game, seen],
  );
  const named = useRatings(asked);
  const unsure = useMemo(() => {
    const listed = new Set(top?.map((r) => r.team));
    return [...named.values()]
      .filter(
        (r) =>
          r.game === game &&
          !listed.has(r.team) &&
          r.rank === undefined &&
          !r.into &&
          isStrength(r) &&
          (!league || r.league === league) &&
          (!among || (!!r.league && among.has(r.league))) &&
          own.now - r.lastPlayed < LISTED_DAYS * DAY,
      )
      .sort((a, b) => b.rating - a.rating);
  }, [named, top, game, league, among, own.now]);
  const ids = useMemo(
    () =>
      top
        ? [
            ...top.slice(0, shown).map((r) => r.team),
            ...top.slice(shown).flatMap((r) => (seen.followsCompetitor(r.team) ? [r.team] : [])),
            ...unsure.map((r) => r.team),
          ]
        : NONE,
    [top, shown, seen, unsure],
  );
  const archived = useArchived(own.atlas, NONE, ids);
  // On the sample the weeks are worked out in the browser, a game at a time: only where a page
  // asks for them (a game's own table), not for every game of the Rankings tab at once.
  const trends = useStrengthHistories(ids, own.now, wanted ? game : undefined);
  const names = useLeagueNames(game);
  const fideTop = useFideTop(game === "chess");
  const liveTop = useChessLiveTop(game === "chess");
  const atlas = archived.atlas;
  const board = useMemo(() => ({ ...own, atlas }), [own, atlas]);
  const systems = useMemo(() => {
    const out: System[] = [];
    const part = !!league || !!among;
    // The greyed ones stand among the placed and take no number.
    const placed = new Map((top ?? []).filter((r) => !r.idle).map((r, i) => [r.team, i + 1]));
    const place = (r: { team: string }) => placed.get(r.team) ?? 0;
    if (top?.length)
      out.push({
        id: "kiming",
        tab: KIMING_RATING,
        title: KIMING_RATING,
        // What it is, in a line (RATINGS.md §10.4), in the game's own word for what it counts.
        about: `Kiming's own estimate from every ${atlas.discipline(game as DisciplineId).unit.one} played, updated daily`,
        unit: "rating",
        moves: false,
        places: [...top, ...unsure].map((r, i) => ({
          id: r.team,
          name: r.name,
          // In a table of some leagues the numbers are its own; the game's stand beside them.
          rank: r.idle || i >= top.length ? 0 : part ? place(r) : (r.rank ?? i + 1),
          ...(part && r.rank !== undefined && { overall: r.rank }),
          ...(r.idle && { idle: true }),
          ...(i >= top.length && !r.idle && { unsure: true }),
          ...(r.left && { gone: r.left.name.trim() }),
          ...((r as TableRated).kept && { kept: true }),
          ...(r.rebuilt && { rebuilt: true }),
          value: r.rating,
          deviation: r.deviation,
          series: r.series,
          lastPlayed: r.lastPlayed,
          league: r.league,
          // A league whose name is not known says nothing as "League".
          leagueName: r.league && names.has(r.league) ? names.get(r.league) : undefined,
          trend: trends.get(r.team)?.map((p) => p.rating),
        })),
      });
    // For chess FIDE's list is the one somebody else keeps; the sample world has a list of its own.
    const theirs = atlas.world.rankings.find((r) => r.discipline === game && r.entries.length);
    if (theirs && !(game === "chess" && fideTop)) {
      // The sample's chess list stands for FIDE's classical list, beside the live tables.
      const chess = game === "chess" && liveTop;
      const title = chess ? "FIDE classical rating" : theirs.title.replace(DAY_AT_END, "");
      out.push({
        id: "official",
        tab: chess ? "Classical" : title.replace(/\s*world\s*/i, " "),
        title,
        ...(chess && { keeper: "FIDE", speed: "standard" as const }),
        day: DAY_AT_END.exec(theirs.title)?.[1],
        about: chess ? undefined : OFFICIAL_ABOUT[game],
        unit: chess ? "rating" : "points",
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
    if (game === "chess" && fideTop) {
      out.push(...fideSystems(fideTop));
    } else if (fideTop === null && !theirs) {
      const fide = fidePlaces(atlas, game);
      if (fide.length)
        out.push({
          id: "official",
          tab: "FIDE rating",
          title: "FIDE rating",
          about: FIDE_EVENTS_ABOUT,
          unit: "rating",
          moves: false,
          places: fide,
        });
    }
    // Kiming's live tables beside FIDE's, never in their place.
    if (game === "chess" && liveTop)
      out.push(...liveSystems(liveTop, withheldOf(seen), fideTop?.day));
    return out;
  }, [top, unsure, league, among, atlas, game, trends, names, fideTop, liveTop, seen]);
  return {
    systems,
    board,
    waiting: (isRated(game) && top === undefined) || fideTop === undefined || liveTop === undefined,
  };
}
