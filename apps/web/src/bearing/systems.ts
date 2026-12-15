import { type Atlas, type DisciplineId, type Match, winnerOf } from "@bearing/domain";
import { useMemo } from "react";
import type { LiveView } from "@bearing/domain/predict";
import { type ChessLiveTop, useChessLiveTop } from "../lib/live-rating";
import { type FideTop, useFideTop } from "../lib/fide";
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
  return system.places.some((p) => p.idle)
    ? { ...system, places: system.places.filter((p) => !p.idle) }
    : system;
}

/** What Kiming's own table is called wherever it is offered. */
export const KIMING_RATING = "Kiming rating";
/** And what it is, in a line (RATINGS.md §10.4). */
export const KIMING_ABOUT = "Kiming's own estimate from every map played, updated daily";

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
  { list: "standard", id: "official", tab: "Standard", speed: "classical" },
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
        title: `FIDE ${tab} rating`,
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

/** Kiming's live tables, as the tabs show them, beside FIDE's: a control each, then overall. */
const LIVE_TABLES = [
  {
    view: "standard",
    id: "live",
    tab: "Standard",
    title: "Kiming live standard rating",
    about: "FIDE's standard rating with every rated round since",
  },
  {
    view: "rapid",
    id: "live-rapid",
    tab: "Rapid",
    title: "Kiming live rapid rating",
    about: "FIDE's rapid and standard ratings, half each, with every rated round since",
  },
  {
    view: "blitz",
    id: "live-blitz",
    tab: "Blitz",
    title: "Kiming live blitz rating",
    about: "FIDE's blitz and standard ratings, half each, with every rated round since",
  },
  {
    view: "overall",
    id: "overall",
    tab: "Overall",
    title: "Kiming overall",
    about: "Classical 4/7, rapid 2/7, blitz 1/7, of the time controls each player is active in",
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
export function liveSystems(top: ChessLiveTop): System[] {
  const players = new Map(top.players.map((p) => [p.id, p]));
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
        delta: p.change,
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
 * `shown`: how many of Kiming's places the page draws; only those, and the teams the viewer
 * follows, are looked up (their marks, pages and trends), however long the table. `limit`:
 * how much of Kiming's table is read at all (`useTopRatings`); all of it where not given.
 */
export function useSystems(
  own: Board,
  game: string,
  { league, shown, limit }: { league?: string; shown: number; limit?: number },
): { systems: System[]; board: Board; waiting: boolean } {
  const best = useTopRatings(game, limit);
  const group = useGroupRatings(game, league);
  const top: Rated[] | undefined = league ? group : best;
  const { atlas: seen } = own;
  const ids = useMemo(
    () =>
      top
        ? [
            ...top.slice(0, shown).map((r) => r.team),
            ...top.slice(shown).flatMap((r) => (seen.followsCompetitor(r.team) ? [r.team] : [])),
          ]
        : NONE,
    [top, shown, seen],
  );
  const archived = useArchived(own.atlas, NONE, ids);
  const trends = useStrengthHistories(ids, own.now);
  const names = useLeagueNames(game);
  const fideTop = useFideTop(game === "chess");
  const liveTop = useChessLiveTop(game === "chess");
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
          rank: r.idle ? 0 : (r.rank ?? i + 1),
          ...(r.idle && { idle: true }),
          ...(r.rebuilt && { rebuilt: true }),
          value: r.rating,
          deviation: r.deviation,
          series: r.series,
          lastPlayed: r.lastPlayed,
          league: r.league,
          leagueName: r.league ? groupName(r.league, names.get(r.league)) : undefined,
          trend: trends.get(r.team)?.map((p) => p.rating),
        })),
      });
    // For chess FIDE's list is the one somebody else keeps; the sample world has a list of its own.
    const theirs = atlas.world.rankings.find((r) => r.discipline === game && r.entries.length);
    if (theirs && !(game === "chess" && fideTop)) {
      const title = theirs.title.replace(DAY_AT_END, "");
      // The sample's chess list stands for FIDE's standard list, beside the live tables.
      const chess = game === "chess" && liveTop;
      out.push({
        id: "official",
        tab: chess ? "Standard" : title.replace(/\s*world\s*/i, " "),
        title,
        ...(chess && { keeper: "FIDE", speed: "standard" as const }),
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
    if (game === "chess" && liveTop) out.push(...liveSystems(liveTop));
    return out;
  }, [top, atlas, game, trends, names, fideTop, liveTop]);
  return {
    systems,
    board,
    waiting: (isRated(game) && top === undefined) || fideTop === undefined || liveTop === undefined,
  };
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
