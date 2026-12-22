/**
 * Kiming's rating history as files (RATINGS-V2.md §9.3–9.4, decision 18b): what the ratings
 * builder (`scripts/history`, `ratings-build`) writes for R2 and what the team pages and the Eras
 * pages read back. This file is the contract between the two, as `chess-history.ts` is for chess.
 *
 * Every file is JSON, stored gzipped and served with `Content-Encoding: gzip`. Every file but a
 * manifest is named by a hash of what it holds and never changes; a manifest, one per game, is
 * small, lives five minutes, and names the files of its game that are current:
 *
 *     ratings/v1/<game>/manifest.json            the model, the build, the shards' and years' hashes
 *     ratings/v1/<game>/t/<shard>.<hash>.json    the teams of a shard: name, first and last series,
 *                                                the years they have points in, their peak
 *     ratings/v1/<game>/y/<year>-<shard>.<hash>.json   those teams' points of one year, both histories
 *     ratings/v1/<game>/eras.<hash>.json         the game's eras: spans, runs at #1, leads
 *
 * A team is in shard `fnv1a(team) % shards`. Each build is of one model (`historyModelOf`); a
 * change of model is a new build whose files sit beside the old ones until its manifest goes up
 * last, so readers switch to it whole. `v1` changes only when old readers could not read a file.
 *
 * Points are of two kinds (§9.1): "then", as Kiming showed them at the time (a point per match
 * day, the fit at the end of the day; a point a Monday while idle), and "now", a month's end as
 * known with every result since (a two-sided fit, each team with its line-up of that month).
 * Days are whole days since 1970-01-01 (UTC), the moment of a point its 00:00.
 */

import { fnv1a } from "./chess-history.ts";
import {
  type Eras,
  type NowMonth,
  type Peak,
  type ThenPoint,
  erasOf,
  peakOf,
} from "./predict/history.ts";

/** The folder every game's files live under. */
export const RATINGS_ROOT = "ratings/v1";

/** The names of the files. */
export const ratingsKeys = {
  manifest: (game: string) => `${RATINGS_ROOT}/${game}/manifest.json`,
  teams: (game: string, shard: number, hash: string) =>
    `${RATINGS_ROOT}/${game}/t/${shard}.${hash}.json`,
  year: (game: string, year: number, shard: number, hash: string) =>
    `${RATINGS_ROOT}/${game}/y/${year}-${shard}.${hash}.json`,
  eras: (game: string, hash: string) => `${RATINGS_ROOT}/${game}/eras.${hash}.json`,
};

/** The shard a team's files are in. */
export function ratingShardOf(team: string, shards: number): number {
  return fnv1a(team) % shards;
}

/** A game's manifest. */
export interface RatingsManifest {
  v: 1;
  game: string;
  /** The model the files were built with (`historyModelOf`). */
  model: string;
  /** When it was built, ISO. */
  built: string;
  /** The last Monday of the "then" points (a day): the store's recent weeks carry on from it. */
  through: number;
  /** The last month-end of the "now" points (a day). */
  nowThrough: number;
  series: number;
  /** Teams with points. */
  teams: number;
  /** Shards a year's and the teams' files are cut into, a power of two. */
  shards: number;
  /** The teams' files' hashes, by shard. */
  index: string[];
  /** Each year's files' hashes, by shard ("" where a shard has no team that year). */
  years: Record<string, string[]>;
  eras: string;
}

/** A "then" point: [day, rating, deviation, the strengths' rating, the player Elo's (0: none)]. */
export type ThenRow = [number, number, number, number, number];
/** A "now" point: [day of the month's end, rating, deviation, placed (1) or not (0)]. */
export type NowRow = [number, number, number, 0 | 1];

/** One year of the teams of a shard. */
export interface RatingsYear {
  v: 1;
  game: string;
  model: string;
  year: number;
  /** Each team's points as known then, by team. */
  asThen: Record<string, ThenRow[]>;
  /** Each team's month-ends as known now, by team. */
  asNow: Record<string, NowRow[]>;
}

/**
 * A team in its shard's index: [name it last played under, first day played, last day played,
 * the years it has points in, its peak (`peakOf`) as [first month-end, last month-end, rating]].
 */
export type TeamEntry = [string, number, number, number[], [number, number, number]?];

export interface RatingsTeams {
  v: 1;
  game: string;
  model: string;
  teams: Record<string, TeamEntry>;
}

/** A game's eras (RATINGS-V2.md §7.5), the lists cut to their heads. */
export interface RatingsEras {
  v: 1;
  game: string;
  model: string;
  /** The first and last month-ends read (days). */
  from: number;
  to: number;
  /** Until this day the game's results are few (its first year): a span before it is marked. */
  thin: number;
  names: Record<string, string>;
  /**
   * [year, team, month-ends at #1, month-ends read, teams level with it]; absent from files built
   * before 2027.
   */
  years?: [number, string, number, number, string[]?][];
  /** [team, first month-end, last month-end, dominance in ‰, months of 12 in the top 10]. */
  spans: [string, number, number, number, number][];
  /** [team, first month-end, last month-end, months at #1]. */
  runs: [string, number, number, number][];
  /** [team, over, month-end, points ahead, chance per map in ‰]. */
  leads: [string, string, number, number, number][];
}

/** How many of each list an eras file keeps. */
export const ERAS_KEPT = { spans: 15, runs: 10, leads: 10 } as const;

const DAY = 24 * 60 * 60 * 1000;
const dayOf = (t: number) => Math.round(t / DAY);
const yearOf = (day: number) => new Date(day * DAY).getUTCFullYear();

/** Teams a shard holds at most, on average: a year's file of a busy game stays small. */
const SHARD_TEAMS = 128;

/** What one game's build is made from. */
export interface RatingsInput {
  game: string;
  model: string;
  /** When it is built. */
  built: number;
  /** The last Monday walked (`walkDays`). */
  through: number;
  /** Every team's name as it last played, and its first and last series. */
  teams: ReadonlyMap<string, { name: string; first: number; last: number }>;
  series: number;
  asThen: readonly ThenPoint[];
  asNow: readonly NowMonth[];
  /** A short name from a body's content (12 characters of a hash). */
  hash: (body: string) => string;
}

export interface RatingsBuild {
  manifest: RatingsManifest;
  /** The files, the manifest last. */
  files: { key: string; body: string; manifest?: true }[];
  eras: Eras;
  peaks: Map<string, Peak>;
}

/** Shards for a game of `teams` teams: a power of two, about 128 teams each. */
export function shardsFor(teams: number): number {
  let s = 1;
  while (s * SHARD_TEAMS < teams) s *= 2;
  return s;
}

/** One game's files from its two histories (RATINGS-V2.md §9.3), as JSON without spaces. */
export function buildRatingFiles(input: RatingsInput): RatingsBuild {
  const { game, model, hash } = input;
  const thenBy = new Map<string, ThenRow[]>();
  for (const p of input.asThen) {
    const list = thenBy.get(p.team) ?? [];
    list.push([dayOf(p.at), p.rating, p.deviation, p.smoother, p.elo ?? 0]);
    thenBy.set(p.team, list);
  }
  const nowBy = new Map<string, NowRow[]>();
  for (const m of input.asNow)
    for (const t of m.teams) {
      const list = nowBy.get(t.team) ?? [];
      list.push([dayOf(m.at), Math.round(t.rating), Math.round(t.deviation), t.placed ? 1 : 0]);
      nowBy.set(t.team, list);
    }
  const monthAts = input.asNow.map((m) => m.at);
  const peaks = new Map<string, Peak>();
  for (const [team, rows] of nowBy) {
    const p = peakOf(
      rows.map(([d, rating, , placed]) => ({ at: d * DAY, rating, placed: placed === 1 })),
      monthAts,
    );
    if (p) peaks.set(team, p);
  }

  const ids = [...new Set([...thenBy.keys(), ...nowBy.keys()])].sort();
  const shards = shardsFor(ids.length);
  const files: RatingsBuild["files"] = [];
  const put = (key: string, value: unknown) => files.push({ key, body: JSON.stringify(value) });

  // The years' files, shard by shard.
  const byShardYear = new Map<string, RatingsYear>();
  const yearsOf = new Map<string, Set<number>>();
  const fileOf = (team: string, year: number) => {
    const shard = ratingShardOf(team, shards);
    const k = `${year}|${shard}`;
    let f = byShardYear.get(k);
    if (!f) {
      f = { v: 1, game, model, year, asThen: {}, asNow: {} };
      byShardYear.set(k, f);
    }
    const ys = yearsOf.get(team) ?? new Set<number>();
    ys.add(year);
    yearsOf.set(team, ys);
    return f;
  };
  for (const team of ids) {
    for (const row of thenBy.get(team) ?? [])
      (fileOf(team, yearOf(row[0])).asThen[team] ??= []).push(row);
    for (const row of nowBy.get(team) ?? [])
      (fileOf(team, yearOf(row[0])).asNow[team] ??= []).push(row);
  }
  const years: Record<string, string[]> = {};
  for (const [k, f] of [...byShardYear].sort(([a], [b]) => a.localeCompare(b))) {
    const shard = Number(k.split("|")[1]);
    const body = JSON.stringify(f);
    const h = hash(body);
    (years[f.year] ??= Array.from({ length: shards }, () => ""))[shard] = h;
    files.push({ key: ratingsKeys.year(game, f.year, shard, h), body });
  }

  // The teams' index, shard by shard.
  const index: string[] = [];
  for (let shard = 0; shard < shards; shard++) {
    const teams: Record<string, TeamEntry> = {};
    for (const team of ids) {
      if (ratingShardOf(team, shards) !== shard) continue;
      const t = input.teams.get(team);
      const peak = peaks.get(team);
      teams[team] = [
        t?.name ?? "",
        t ? dayOf(t.first) : 0,
        t ? dayOf(t.last) : 0,
        [...(yearsOf.get(team) ?? [])].sort((a, b) => a - b),
        ...(peak ? [[dayOf(peak.from), dayOf(peak.to), Math.round(peak.rating)]] : []),
      ] as TeamEntry;
    }
    const body = JSON.stringify({ v: 1, game, model, teams } satisfies RatingsTeams);
    const h = hash(body);
    index.push(h);
    files.push({ key: ratingsKeys.teams(game, shard, h), body });
  }

  // The eras.
  const eras = erasOf(input.asNow);
  const first = [...input.teams.values()].reduce((n, t) => Math.min(n, t.first), Infinity);
  const named = new Set<string>();
  const spans = eras.spans.slice(0, ERAS_KEPT.spans);
  const runs = eras.runs.slice(0, ERAS_KEPT.runs);
  const leads = eras.leads.slice(0, ERAS_KEPT.leads);
  for (const y of eras.years) for (const team of [y.team, ...(y.level ?? [])]) named.add(team);
  for (const s of spans) named.add(s.team);
  for (const r of runs) named.add(r.team);
  for (const l of leads) named.add(l.team).add(l.over);
  const erasFile: RatingsEras = {
    v: 1,
    game,
    model,
    from: monthAts.length ? dayOf(monthAts[0]!) : 0,
    to: monthAts.length ? dayOf(monthAts.at(-1)!) : 0,
    thin: Number.isFinite(first) ? dayOf(first) + 365 : 0,
    names: Object.fromEntries([...named].sort().map((t) => [t, input.teams.get(t)?.name ?? ""])),
    years: eras.years.map((y) =>
      y.level ? [y.year, y.team, y.months, y.of, y.level] : [y.year, y.team, y.months, y.of],
    ),
    spans: spans.map((s) => [
      s.team,
      dayOf(s.from),
      dayOf(s.to),
      Math.round(s.dominance * 1000),
      s.months,
    ]),
    runs: runs.map((r) => [r.team, dayOf(r.from), dayOf(r.to), r.months]),
    leads: leads.map((l) => [
      l.team,
      l.over,
      dayOf(l.at),
      Math.round(l.lead),
      Math.round(l.chance * 1000),
    ]),
  };
  const erasBody = JSON.stringify(erasFile);
  const erasHash = hash(erasBody);
  files.push({ key: ratingsKeys.eras(game, erasHash), body: erasBody });

  const manifest: RatingsManifest = {
    v: 1,
    game,
    model,
    built: new Date(input.built).toISOString(),
    through: dayOf(input.through),
    nowThrough: monthAts.length ? dayOf(monthAts.at(-1)!) : 0,
    series: input.series,
    teams: ids.length,
    shards,
    index,
    years,
    eras: erasHash,
  };
  put(ratingsKeys.manifest(game), manifest);
  files.at(-1)!.manifest = true;
  return { manifest, files, eras, peaks };
}

/** The keys a team's history is read from: its index shard, then its years' shards. */
export function teamKeys(manifest: RatingsManifest, team: string) {
  const shard = ratingShardOf(team, manifest.shards);
  return {
    index: ratingsKeys.teams(manifest.game, shard, manifest.index[shard]!),
    year: (year: number) => {
      const h = manifest.years[year]?.[shard];
      return h ? ratingsKeys.year(manifest.game, year, shard, h) : undefined;
    },
  };
}

/** A content hash that needs no library: FNV-1a twice, 12 hex characters (the sample's). */
export function quickHash(body: string): string {
  const a = fnv1a(body).toString(16).padStart(8, "0");
  const b = fnv1a(`${body.length}:${body.slice(-64)}`)
    .toString(16)
    .padStart(8, "0");
  return (a + b).slice(0, 12);
}
