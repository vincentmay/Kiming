import { useMemo } from "react";
import type { Atlas, DisciplineId } from "@bearing/domain";
import { LISTED_DAYS, type LiveView } from "@bearing/domain/predict";
import { type FideTop, useFideTop } from "~/data/fide";
import { type ChessLiveTop, useChessLiveTop } from "~/data/live-rating";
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
import { withheldOf } from "~/viewer/hidden-scores";
import type { Board } from "./board";

/** Where a team or player stands in its game's ranking, if it is in one. */
export function rankOf(atlas: Atlas, discipline: string, id: string): number | undefined {
  const entries = atlas.world.rankings.find((r) => r.discipline === discipline)?.entries ?? [];
  const at = entries.findIndex((e) => e.competitorId === id);
  return at < 0 ? undefined : (entries[at]!.rank ?? at + 1);
}

/**
 * The ranking systems of a game, side by side: Kiming's own rating wherever Kiming rates the
 * game, and beside it the one somebody else keeps (Valve's ranking for Counter-Strike, FIDE's
 * ratings for chess). Every system is reduced to the same places, so that the screens draw them
 * all alike and need to know nothing about how any of them is worked out.
 */

/**
 * Kiming's own, or the one the game's makers or governing body keep. Chess has three that FIDE
 * keeps: standard (as `official`), rapid and blitz.
 */
export type SystemId =
  | "kiming"
  | "official"
  | "rapid"
  | "blitz"
  | "live"
  | "live-rapid"
  | "live-blitz"
  | "overall";

const SYSTEM_IDS: readonly SystemId[] = [
  "kiming",
  "official",
  "rapid",
  "blitz",
  "live",
  "live-rapid",
  "live-blitz",
  "overall",
];

/** Whether a value from an address names a system. */
export function isSystemId(value: unknown): value is SystemId {
  return SYSTEM_IDS.includes(value as SystemId);
}

export interface Place {
  /** The team or player, or "" for one Kiming does not know (`name` then says who). */
  id: string;
  name: string;
  /** Its number; 0 for a greyed place (`idle`), which is listed without one. */
  rank: number;
  /**
   * Kiming's (RATINGS-V2.md §11.3): listed in rating order but greyed and without a number, as it
   * has not played within its game's active window; `lastPlayed` says since when.
   */
  idle?: boolean;
  /** Kiming's: rated, but too unsurely to be given a number yet; `deviation` says by how much. */
  unsure?: boolean;
  /** Kiming's: its players have since played for another team, by this name: no place either. */
  gone?: string;
  /** Kiming's: a result of theirs is kept for later, so the figures are not said. */
  kept?: boolean;
  /** Kiming's, in one league's table: the place among all teams of the game. */
  overall?: number;
  /** Kiming's: it kept only a minority of its line-up, and is within its 10 series since. */
  rebuilt?: boolean;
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
  /** For one Kiming may not hold (a chess player in no event it has): what it is, so that its
   * page opens all the same, its picture, and its country, which a player's colour comes from. */
  kind?: "team" | "player";
  image?: string;
  country?: string;
  /** Kiming's: the group its strength is measured against (`tier:a`, `ps-league-293`), and its
   * name for a tag ("Tier A", "LCK"). */
  league?: string;
  leagueName?: string;
  /** Kiming's: the rating week by week over the last half year, oldest first. */
  trend?: number[];
  /** Kiming's live chess rating: FIDE's rating it rests on, and Kiming's change since. */
  fide?: number;
  delta?: number;
  /** Kiming's overall chess figure: the live ratings it is made of, where they are at hand. */
  parts?: Partial<Record<"standard" | "rapid" | "blitz", number>>;
}

export interface System {
  id: SystemId;
  /** Short, for a tab: "Kiming rating", "Valve ranking". */
  tab: string;
  /** In full, for the page's title: "Valve world ranking". */
  title: string;
  /** Who keeps it, where the tab does not say: "FIDE" for its lists, whose tabs are the speeds. */
  keeper?: string;
  /**
   * Chess: the time control the table is of, or Kiming's overall view. Tables of a control are
   * chosen by control first, then by who keeps them (FIDE, or Kiming live).
   */
  speed?: LiveView;
  /** What it is, in a line, where its name does not say. */
  about?: string;
  /** The day the system was last updated, where it says (YYYY-MM-DD). */
  day?: string;
  /** A live table: a day in the month of FIDE's list it counts on from. */
  since?: string;
  /** Ratings are figures; points are counted. */
  unit: "rating" | "points";
  /** Whether the system says how places moved. */
  moves: boolean;
  places: Place[];
}

/**
 * A system with its numbered places alone: what the pictures drawn from a table compare (how
 * close the top is, two systems side by side), which a greyed place without a number is not.
 */
export function placedOnly(system: System): System {
  return system.places.some((p) => p.idle || p.unsure)
    ? { ...system, places: system.places.filter((p) => !p.idle && !p.unsure) }
    : system;
}

/** What Kiming's own table is called wherever it is offered. */
export const KIMING_RATING = "Kiming rating";

const NONE: string[] = [];

const DAY_AT_END = /\s*·?\s*(\d{4}-\d{2}-\d{2})$/;

/**
 * What one of FIDE's top lists is, in a line: by whom, and who is on it. A player is listed only
 * with a game in that time control within the year (RATINGS-V2.md §8.7, `convex/fide.ts`).
 */
export function fideAbout(speed: string): string {
  return `FIDE ratings via Lichess, players with a ${speed} game in the last 12 months`;
}

/** And what stands in for them, before the first lists or without a backend. */
export const FIDE_EVENTS_ABOUT = "Players in Kiming's recent events, by their FIDE rating";

/** FIDE's three lists, as the tabs show them: standard first, and the one a page opens on. */
const FIDE_LISTS = [
  { list: "standard", id: "official", tab: "Classical", speed: "classical" },
  { list: "rapid", id: "rapid", tab: "Rapid", speed: "rapid" },
  { list: "blitz", id: "blitz", tab: "Blitz", speed: "blitz" },
] as const;

/** FIDE's top lists, as Kiming last put them together, a system each. */
export function fideSystems(top: FideTop): System[] {
  const players = new Map(top.players.map((p) => [p.id, p]));
  return FIDE_LISTS.flatMap(({ list, id, tab, speed }) => {
    const places = top[list].flatMap((p): Place[] => {
      const who = players.get(p.id);
      if (!who) return [];
      return [
        {
          id: p.id,
          name: who.name,
          rank: p.rank,
          value: p.rating,
          note: who.title,
          kind: "player",
          image: who.image,
          country: who.country,
        },
      ];
    });
    if (!places.length) return [];
    return [
      {
        id,
        tab,
        title: `FIDE ${speed} rating`,
        keeper: "FIDE",
        speed: list,
        about: fideAbout(speed),
        day: top.day,
        unit: "rating" as const,
        moves: false,
        places,
      },
    ];
  });
}

/** The teams of a game's biggest events at hand, no more than one read of ratings answers for. */
function entrantsOf(atlas: Atlas, game: string): string[] {
  const big = atlas.world.tournaments.filter(
    (t) => t.discipline === game && (t.tier === "S" || t.tier === "A"),
  );
  return [...new Set(big.flatMap((t) => t.participantIds))].sort().slice(0, 60);
}

/** Kiming's live tables, as the tabs show them, beside FIDE's: a control each, then overall. */
const LIVE_TABLES = [
  {
    view: "standard",
    id: "live",
    tab: "Classical",
    title: "Kiming live classical rating",
    about: "FIDE's classical rating with every rated round since its list",
  },
  {
    view: "rapid",
    id: "live-rapid",
    tab: "Rapid",
    title: "Kiming live rapid rating",
    about: "FIDE's rapid rating with every rated game since its list",
  },
  {
    view: "blitz",
    id: "live-blitz",
    tab: "Blitz",
    title: "Kiming live blitz rating",
    about: "FIDE's blitz rating with every rated game since its list",
  },
  {
    view: "overall",
    id: "overall",
    tab: "Overall",
    title: "Kiming overall",
    about:
      "Kiming's own figure across time controls: classical counts four times, rapid twice, blitz once",
  },
] as const satisfies readonly {
  view: LiveView;
  id: SystemId;
  tab: string;
  title: string;
  about: string;
}[];

/** What a live table is called on a tab that picks who keeps it. */
export const KIMING_LIVE = "Kiming live";

/** Kiming's live chess tables, a system each (RATINGS-V2.md §8.3, §8.6). */
export function liveSystems(top: ChessLiveTop, withheld?: Set<string>, since?: string): System[] {
  const players = new Map(top.players.map((p) => [p.id, p]));
  const live = (["standard", "rapid", "blitz"] as const).map(
    (view) => [view, new Map(top[view].map((p) => [p.id, p.rating]))] as const,
  );
  return LIVE_TABLES.flatMap(({ view, id, tab, title, about }) => {
    const places = top[view].map((p): Place => {
      const who = players.get(p.id);
      return {
        id: p.id,
        name: who?.name ?? "",
        rank: p.rank,
        value: p.rating,
        note: who?.title,
        kind: "player",
        image: who?.image,
        country: who?.country,
        fide: p.fide,
        ...(withheld?.has(p.id) && { kept: true }),
        delta: p.fide !== undefined ? p.rating - p.fide : p.change,
        ...(view === "overall" && {
          parts: Object.fromEntries(live.map(([k, of]) => [k, of.get(p.id)])),
        }),
      };
    });
    if (!places.length) return [];
    return [
      {
        id,
        tab,
        title,
        keeper: "Kiming",
        speed: view,
        about,
        since,
        unit: "rating" as const,
        moves: false,
        places,
      },
    ];
  });
}

/**
 * Chess players in the events at hand with a FIDE rating, the strongest first: what stands in
 * for FIDE's top list where Kiming has none yet. It leaves out everyone not playing now.
 */
export function fidePlaces(atlas: Atlas, game: string): Place[] {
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

/** Who keeps a game's rankings, in a word each, Kiming first: "Kiming, Valve". */
export function keepersOf(atlas: Atlas, game: string): string {
  // Chess: Kiming's live ratings beside FIDE's lists (the world's chess list is FIDE's).
  if (game === "chess") return "Kiming, FIDE";
  const theirs = atlas.world.rankings.find((r) => r.discipline === game && r.entries.length);
  return [
    isRated(game) ? "Kiming" : undefined,
    theirs ? theirs.title.replace(DAY_AT_END, "").split(" ")[0] : undefined,
    game === "chess" ? "FIDE" : undefined,
  ]
    .filter(Boolean)
    .join(", ");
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
          own.now - r.lastPlayed < LISTED_DAYS * 86_400_000,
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
