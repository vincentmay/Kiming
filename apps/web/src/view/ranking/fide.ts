import type { Atlas } from "@bearing/domain";
import type { LiveView } from "@bearing/domain/predict";
import type { FideTop } from "~/data/fide";
import type { ChessLiveTop } from "~/data/live-rating";
import type { Place, System, SystemId } from "./system";

/**
 * What one of FIDE's top lists is, in a line: by whom, and who is on it. A player is listed only
 * with a game in that time control within the year (RATINGS-V2.md §8.7, `convex/fide.ts`).
 */
function fideAbout(speed: string): string {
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
export function entrantsOf(atlas: Atlas, game: string): string[] {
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
