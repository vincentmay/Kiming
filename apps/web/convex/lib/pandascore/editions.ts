import { type DisciplineId, isMinor } from "@bearing/domain";
import { HOUR } from "@bearing/domain/days";
import {
  mapSerie,
  type PandaEdition,
  type PandaLeague,
  type PandaMatch,
  type PandaSerie,
  type PandaStage,
  seriesToFollow,
} from "@bearing/domain/pandascore";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { plain } from "../compare";
import { fingerprint, readDigests } from "../digests";
import { Allowance, get } from "./requests";

/** The tiers that are followed every hour: "s" is the top of the game, "d" the bottom. */
const TIERS = ["s", "a", "b"] as const;

/** Editions of those tiers followed at once, per game. */
const SERIES = 10;

/**
 * How much of a game the hourly sync follows, where it is not the first three games' ten
 * editions of tiers S to B and their tiers C and D in turn. Valorant, Dota 2 and Rainbow Six
 * Siege (2026-11-30) start smaller, to fit the hour's allowance: five editions of tiers S to B,
 * none below, at most `budget` requests, `pace` milliseconds apart, so that no game's run goes
 * past PandaScore's sixty a minute.
 */
export const FOLLOW: Record<
  string,
  { editions: number; low: boolean; budget?: number; pace?: number }
> = {
  valorant: { editions: 5, low: false, budget: 50, pace: 1_000 },
  dota2: { editions: 5, low: false, budget: 50, pace: 1_000 },
  r6siege: { editions: 5, low: false, budget: 50, pace: 1_000 },
};

export const followOf = (slug: string) => FOLLOW[slug] ?? { editions: SERIES, low: true };

/** Between the hourly runs of two games, so that their requests are spread out. */
const GAME_GAP = 20_000;

/** A game whose run is paced takes about a minute: the next one waits that long. */
const PACED_GAP = 60_000;

/** The tiers below, followed in turn: each edition every `TURNS` hours. */
const LOW_TIERS = ["c", "d"] as const;

const TURNS = 6;

/** Editions of tiers C and D read in one hour, per game. */
const LOW_PER_RUN = 4;

/** Below this many requests left in the hour, as PandaScore counts them, tiers C and D wait. */
const LOW_RESERVE = 300;

const CHUNK = 60;

export type Listed = PandaMatch & {
  serie_id?: number;
  tournament?: { tier?: string | null };
  videogame?: { slug?: string };
};

/**
 * Hand an edition over to the store. Most of an event is the same from one hour to the next:
 * each piece is handed over only if it differs from the piece handed over last time, which is
 * told from its fingerprint alone. An edition long over (`past`) is handed over once, in larger
 * pieces and without fingerprints. Who played it for each team goes to `lineups`, which the
 * roster history is made from (`rosters.ts`); the stints, which every screen reads, are left to
 * the editions followed now.
 *
 * Returns roughly how much was handed over, in characters.
 */
async function store(
  ctx: ActionCtx,
  source: PandaSerie,
  discipline: DisciplineId,
  past = false,
): Promise<number> {
  const mapped = plain(mapSerie(source, discipline, Date.now()));
  const minor = isMinor(mapped.tournament.tier);
  const { start, end } = mapped.tournament;
  const scope = mapped.tournament.id;
  const lineups = mapped.lineups.map((l) => ({
    key: `e|${scope}|${l.team}`,
    team: l.team,
    game: discipline,
    src: "events" as const,
    played: [{ from: start, to: end, who: l.who, roles: l.roles }],
    ...(minor && { minor }),
  }));
  const known: Record<string, string> = past ? {} : await readDigests(ctx, scope);
  const pieces = <T>(
    kind: "competitors" | "stints" | "matches" | "lineups",
    all: T[],
    size: number,
  ) =>
    Array.from({ length: Math.ceil(all.length / size) }, (_, i) => {
      const piece = all.slice(i * size, (i + 1) * size);
      return { piece, digest: { key: `${scope}:${kind}:${i}`, hash: fingerprint(piece) } };
    }).filter(({ digest }) => past || known[digest.key] !== digest.hash);
  const size = past ? 3 * CHUNK : CHUNK;
  const note = (digest: { key: string; hash: string }) => (past ? {} : { digest });
  for (const { piece, digest } of pieces("competitors", mapped.competitors, size))
    await ctx.runMutation(internal.ingest.put, { competitors: piece, past, ...note(digest) });
  if (!past)
    for (const { piece, digest } of pieces("stints", mapped.stints, size))
      await ctx.runMutation(internal.ingest.put, { stints: piece, ...note(digest) });
  for (const { piece, digest } of pieces("lineups", lineups, size))
    await ctx.runMutation(internal.ingest.put, { lineups: piece, ...note(digest) });
  for (const { piece, digest } of pieces("matches", mapped.matches, size / 2))
    await ctx.runMutation(internal.ingest.put, { matches: piece, minor, ...note(digest) });
  // A League event of the top tiers that is followed now is named apart, with its last day: the
  // jobs that fill in what happened inside its games find it there without reading every event
  // (`lolesports.targets`, `leaguepedia.targets`).
  // So is a Counter-Strike event worth a Wikipedia article, of any year (`wikipedia.events`),
  // and a Dota 2 event of the top tiers followed now, for OpenDota (`opendota.targets`).
  const league = discipline === "lol" && !minor && !past;
  const dota = discipline === "dota2" && !minor && !past;
  const { name, tier } = mapped.tournament;
  const major = discipline === "cs2" && (tier === "S" || /\bmajor\b/i.test(name));
  await ctx.runMutation(internal.ingest.put, {
    tournament: mapped.tournament,
    ...(league && { digest: { key: `league:${scope}`, hash: end } }),
    ...(dota && { digest: { key: `dota:${scope}`, hash: end } }),
    ...(major && { digest: { key: `major:${scope}`, hash: JSON.stringify({ name, start, end }) } }),
  });
  return JSON.stringify(mapped).length;
}

/**
 * One edition read whole: its stages, every match, the brackets and the rosters. Null when
 * PandaScore has no stages for it. Every job that reads an edition reads it here.
 */
export async function readSerie(
  ctx: ActionCtx,
  key: string,
  id: number,
  discipline: DisciplineId,
  how: { allowance?: Allowance; past?: boolean } = {},
): Promise<number | null> {
  const { allowance, past } = how;
  const stages = await get<(PandaStage & { league?: PandaLeague; serie?: PandaEdition })[]>(
    `/series/${id}/tournaments?per_page=50`,
    key,
    allowance,
  );
  const first = stages?.[0];
  if (!stages || !first?.league || !first.serie) return null;
  const matches: PandaMatch[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await get<PandaMatch[]>(
      `/series/${id}/matches?per_page=100&page=${page}&sort=begin_at`,
      key,
      allowance,
    );
    matches.push(...(batch ?? []));
    if (!batch || batch.length < 100) break;
  }
  const brackets: PandaSerie["brackets"] = {};
  const rosters: PandaSerie["rosters"] = {};
  for (const stage of stages) {
    if (stage.has_bracket) {
      const bracket = await get<PandaMatch[]>(
        `/tournaments/${stage.id}/brackets?per_page=100`,
        key,
        allowance,
      );
      if (bracket) brackets[stage.id] = bracket;
    }
    const roster = await get<PandaSerie["rosters"][string]>(
      `/tournaments/${stage.id}/rosters`,
      key,
      allowance,
    );
    if (roster) rosters[stage.id] = roster;
  }
  return store(
    ctx,
    { league: first.league, serie: first.serie, tournaments: stages, matches, brackets, rosters },
    discipline,
    past,
  );
}

/**
 * The editions of tiers C and D to read this hour: those whose turn it is, of all that have a
 * match around now, the busiest first.
 */
export function lowTurn(candidates: number[], hour: number): number[] {
  return candidates.filter((id) => id % TURNS === hour % TURNS).slice(0, LOW_PER_RUN);
}

/** One game's hour: its lists, then each edition worth following, read whole. */
export async function followGame(
  ctx: ActionCtx,
  key: string,
  game: string,
  discipline: DisciplineId,
  follow: ReturnType<typeof followOf>,
  allowance: Allowance,
): Promise<void> {
  // The lists one after another where the game is paced; together where it is not.
  const lists = follow.pace
    ? [
        await get<Listed[]>(`/${game}/matches/running?per_page=100`, key, allowance),
        await get<Listed[]>(`/${game}/matches/upcoming?per_page=100`, key, allowance),
        await get<Listed[]>(`/${game}/matches/past?per_page=100`, key, allowance),
      ]
    : await Promise.all(
        ["running", "upcoming", "past"].map((kind) =>
          get<Listed[]>(`/${game}/matches/${kind}?per_page=100`, key, allowance),
        ),
      );
  const listed = lists.flatMap((l) => l ?? []);
  const top = seriesToFollow(listed, TIERS, follow.editions);
  const low = follow.low
    ? seriesToFollow(listed, LOW_TIERS, 200).filter((id) => !top.includes(id))
    : [];
  // What is followed here is not read again by the history.
  const followed = [...top, ...low].sort((a, b) => a - b).join(",");
  const held: Record<string, string> = await readDigests(ctx, "followed");
  if (held[`followed:${game}`] !== followed)
    await ctx.runMutation(internal.ingest.put, {
      digest: { key: `followed:${game}`, hash: followed },
    });
  for (const id of top) await readSerie(ctx, key, id, discipline, { allowance });
  if (allowance.remaining !== undefined && allowance.remaining < LOW_RESERVE) return;
  for (const id of lowTurn(low, Math.floor(Date.now() / HOUR)))
    await readSerie(ctx, key, id, discipline, { allowance });
}

/**
 * When each game's hourly run begins, in milliseconds after the first: twenty seconds apart,
 * and a minute after a paced game, which takes about that long. The first three games keep the
 * moments they always had.
 */
export function startsOf(slugs: readonly string[]): number[] {
  let at = 0;
  return slugs.map((slug, i) => {
    if (i > 0) at += FOLLOW[slugs[i - 1]!]?.pace ? PACED_GAP : GAME_GAP;
    // The first paced game waits for the unpaced ones before it to be well on their way.
    if (i > 0 && FOLLOW[slug]?.pace && !FOLLOW[slugs[i - 1]!]?.pace) at += PACED_GAP;
    return at;
  });
}
