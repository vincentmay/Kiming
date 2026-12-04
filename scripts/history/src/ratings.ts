/**
 * Kiming's rating history for R2 (RATINGS-V2.md §9.3–9.4, §7.5): every year of every rated team
 * game, built offline from a copy of the store's results and line-ups, in the layout of
 * `packages/domain/src/ratings-history.ts`. The store keeps only the recent weeks (`ratingHistory`);
 * these files carry the years before, and each game's eras.
 *
 * Input, a data folder shaped like the ratings study's copy (`RATINGS_DATA`, from
 * `scripts/research/ratings/pull.mjs --prod` and `pull-lineups.mjs --prod`):
 *
 *     results.jsonl   one result a line: key, game, at, teams, names, winner, score, tier,
 *                     league, label, source ("start.gg" for start.gg's sets, left out)
 *     lineups.jsonl   one line-up row a line: team, game, src ("events"), played [{from, to, who}]
 *
 * Each game is walked twice, each walk on a thread of its own: "then" (`walkDays`, a fit at the
 * end of every day with a result, as production fits once a day) and "now" (`nowMonths`, a
 * two-sided fit at every month's end). The results are read the way the daily job reads them
 * (`seriesOf` and `lineupsBy` of `apps/web/convex/ratingsWalk.ts`), so the files agree with the
 * store's own weeks.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { PANDA_GAMES } from "@bearing/domain/pandascore";
import {
  type NowMonth,
  REACH,
  type SeriesPlayed,
  type TeamRename,
  type ThenPoint,
  WEEK,
  monthEnds,
  mondayOf,
  nowMonths,
  joinSuccessors,
  regionOf,
  strengthOptionsFor,
  successorsOf,
  teamModelOf,
  walkDays,
} from "@bearing/domain/predict";
import { buildRatingFiles } from "@bearing/domain/ratings-history";
import { RATED } from "@bearing/domain/rating";
import { sampleRatingHistory } from "@bearing/domain/sample/rating-history";
import {
  type KeptResult,
  type Spans,
  lineupsAsOf,
  lineupsBy,
  seriesOf,
  spansOf,
} from "../../../apps/web/convex/ratingsWalk.ts";
import { PackWriter, SHORT, contentHash } from "./store.ts";

const DAY = 24 * 60 * 60 * 1000;
/** A month's end is read only with half a year of results before it (as the study did). */
const LEAD_IN = 180 * DAY;

export const RATED_GAMES: string[] = PANDA_GAMES.map((g) => g.discipline);

/** One game's results and line-ups, as a thread is handed them. */
export interface GameData {
  game: string;
  results: (KeptResult & { key: string })[];
  spans: Spans;
  /** League's renames (`ratings-renames`), which join a renamed team's two ids. */
  renames?: TeamRename[];
}

/** Where `ratings-renames` keeps League's renames in the data folder. */
export const RENAMES_FILE = "renames-lol.json";

interface Stored {
  key: string;
  game: string;
  at: number;
  teams: string[];
  names?: string[];
  winner?: number;
  score?: number[];
  tier?: string;
  league?: string;
  label?: string;
  source?: string;
}

/** Read the data folder once, game by game. */
export function readData(dir: string, games: readonly string[]): Map<string, GameData> {
  const out = new Map<string, GameData>(
    games.map((game) => [game, { game, results: [], spans: {} }]),
  );
  const lines = (file: string) => fs.readFileSync(path.join(dir, file), "utf8").split("\n");
  for (const line of lines("results.jsonl")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as Stored;
    const g = out.get(r.game);
    if (!g) continue;
    g.results.push({
      key: r.key,
      at: r.at,
      teams: r.teams,
      names: r.names ?? [],
      winner: r.winner === 0 || r.winner === 1 ? r.winner : undefined,
      score: r.score ?? [],
      tier: r.tier,
      league: r.league,
      // RATINGS-V2.md §4.8: the region the event names, as `ratings.window` reads it.
      region: regionOf(r.label),
      ...(r.source === "start.gg" && { source: "start.gg" as const }),
    });
  }
  for (const line of lines("lineups.jsonl")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as {
      key: string;
      team: string;
      game: string;
      src?: string;
      played?: { from: string; to: string; who: string[] }[];
    };
    const g = out.get(row.game);
    // Only the events' line-ups are of the ids the results use (`ratings.changedLineups`).
    if (!g || row.src !== "events") continue;
    g.spans[row.key] = { team: row.team, spans: spansOf(row.played ?? []) };
  }
  const renames = path.join(dir, RENAMES_FILE);
  const lol = out.get("lol");
  if (lol && fs.existsSync(renames))
    lol.renames = JSON.parse(fs.readFileSync(renames, "utf8")) as TeamRename[];
  for (const g of out.values()) g.results.sort((x, y) => x.at - y.at || x.key.localeCompare(y.key));
  return out;
}

/**
 * What a thread works out: a stretch of one of a game's two histories. The fits of a walk are
 * independent of each other (each is the one answer of a convex problem; a walk only starts
 * each from the last to save steps), so a long walk is cut into stretches of whole weeks, each
 * walked on its own thread from the results before it: the points agree to the fit's tolerance.
 */
export type Job = (
  | { kind: "then"; data: GameData; from: number; to: number; first: boolean }
  | { kind: "now"; data: GameData; months: number[] }
) & {
  /** The work it is guessed to be (`jobsOf`), for the order the jobs are run in. */
  work?: number;
};
export type JobResult =
  | {
      kind: "then";
      game: string;
      from: number;
      points: ThenPoint[];
      through: number;
      seconds: number;
    }
  | { kind: "now"; game: string; from: number; months: NowMonth[]; seconds: number };

/**
 * One game's series as the daily job reads them (start.gg's sets left out, as there): a team that
 * carries on under a new id is one with it (RATINGS-V2.md §5.5, `ratingsNode.rate`).
 */
function seriesFor(data: GameData) {
  const { list: played, names } = seriesOf(data.results, lineupsBy(data.spans));
  const list = joinSuccessors(played, successorsOf(data.game, played, data.renames ?? []));
  return { list, names };
}

/** The work of one thread. */
export function runJob(job: Job): JobResult {
  const t0 = Date.now();
  const { list } = seriesFor(job.data);
  const options = strengthOptionsFor(job.data.game);
  const game = job.data.game;
  if (job.kind === "then") {
    const points: ThenPoint[] = [];
    const through = walkDays(
      list,
      options,
      { from: job.from, to: job.to },
      // A stretch after the first starts with a point for every team, which the walk as a whole
      // does not have: the stretch before ends on the same Monday.
      { point: (p) => (job.first || p.at > job.from) && points.push(p) },
    );
    return {
      kind: "then",
      game,
      from: job.from,
      points,
      through,
      seconds: (Date.now() - t0) / 1000,
    };
  }
  const months = nowMonths(list, options, lineupsAsOf(job.data.spans), job.months);
  return { kind: "now", game, from: job.months[0]!, months, seconds: (Date.now() - t0) / 1000 };
}

/**
 * A game's jobs: its "then" walk cut into stretches of whole weeks and its months into runs, each
 * of about `share` work. A week's work is taken as its days with a result (one fit each) times
 * what a fit reads then: its maps, each counted once for its teams and once more for each side's
 * players (measured on the first full build: the time of a fit follows that best). A month's
 * work is the same within its reach either way.
 */
function jobsOf(data: GameData, now: number, share: number): { jobs: Job[]; total: number } {
  const { list } = seriesFor(data);
  if (!list.length) return { jobs: [], total: 0 };
  let total = 0;
  const ats = list.map((r) => r.at);
  // The running sum of each series' weight, for the weight between two moments.
  const sums = [0];
  for (const r of list as SeriesPlayed[]) {
    const maps = r.score ? Math.max(1, r.score[0]! + r.score[1]!) : 1;
    const seats = ((r.lineups?.[0]?.length ?? 0) + (r.lineups?.[1]?.length ?? 0)) / 2;
    sums.push(sums.at(-1)! + maps * (1 + seats));
  }
  const count = (lo: number, hi: number) => sums[lowerBound(ats, hi)]! - sums[lowerBound(ats, lo)]!;
  const from = mondayOf(ats[0]!) + WEEK;
  const to = mondayOf(now);
  const jobs: Job[] = [];
  let start = from;
  let work = 0;
  for (let at = from + WEEK; at <= to; at += WEEK) {
    const days = new Set<number>();
    for (let i = lowerBound(ats, at - WEEK); i < ats.length && ats[i]! < at; i++)
      days.add(Math.floor(ats[i]! / DAY));
    const w = days.size * count(at - REACH, at);
    work += w;
    total += w;
    if (work >= share || at === to) {
      jobs.push({ kind: "then", data, from: start, to: at, first: start === from, work });
      start = at;
      work = 0;
    }
  }
  if (start === from && !jobs.length)
    jobs.push({ kind: "then", data, from, to: from, first: true, work: 0 });
  // A two-sided fit reads twice the reach, and from nothing: about four days' fits.
  let months: number[] = [];
  work = 0;
  for (const at of monthEnds(ats[0]! + LEAD_IN, now - DAY)) {
    months.push(at);
    const w = 4 * count(at - REACH, at + REACH);
    work += w;
    total += w;
    if (work >= share) {
      jobs.push({ kind: "now", data, months, work });
      months = [];
      work = 0;
    }
  }
  if (months.length) jobs.push({ kind: "now", data, months, work });
  return { jobs, total };
}

function lowerBound(list: readonly number[], x: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]! < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Run the jobs on threads, at most `threads` at once, in the order given. */
async function runAll(jobs: Job[], threads: number, log: (s: string) => void) {
  const worker = new URL("./ratings-worker.ts", import.meta.url);
  const queue = [...jobs];
  const out: JobResult[] = [];
  const run = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const result = await new Promise<JobResult>((resolve, reject) => {
        const w = new Worker(worker, {
          workerData: job,
          resourceLimits: { maxOldGenerationSizeMb: 4096 },
        });
        w.once("message", resolve);
        w.once("error", reject);
      });
      const day = new Date(result.from).toISOString().slice(0, 10);
      log(
        `  ${result.game} ${result.kind} from ${day}: ${result.seconds.toFixed(0)} s (${jobs.length - queue.length} of ${jobs.length} started)`,
      );
      out.push(result);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, threads) }, run));
  return out;
}

export interface BuildReport {
  id: string;
  seconds: number;
  games: {
    game: string;
    model: string;
    series: number;
    teams: number;
    thenPoints: number;
    months: number;
    files: number;
    bytes: number;
    gzipped: number;
    thenSeconds: number;
    nowSeconds: number;
  }[];
}

/**
 * Build every game's files into one pack (`store.ts`) under `out/<id>`, and mark it the latest.
 * `now` is the moment the build is of: the "then" walk ends at its Monday, the "now" months at
 * the month's end before it. Returns what was built, with sizes and times.
 */
export async function buildRatings({
  input,
  out,
  games = RATED_GAMES,
  now = Date.now(),
  threads = Math.max(1, os.availableParallelism() - 2),
  log = console.log,
}: {
  input: string;
  out: string;
  games?: readonly string[];
  now?: number;
  threads?: number;
  log?: (line: string) => void;
}): Promise<BuildReport> {
  const t0 = Date.now();
  log(`Reading ${input}`);
  const data = readData(input, games);
  // Data copies end when they were read: build as of the last result, not of today.
  const last = [...data.values()].reduce((n, g) => Math.max(n, g.results.at(-1)?.at ?? 0), 0);
  const at = Math.min(now, last + DAY);
  log(`Building as of ${new Date(at).toISOString().slice(0, 10)} on ${threads} threads`);
  // Work enough for about six jobs a thread over all games: small enough that the last ones
  // end close together, large enough that each job's first fit (from nothing) costs little.
  const total = [...data.values()].reduce((n, g) => n + jobsOf(g, at, Infinity).total, 0);
  const jobs = [...data.values()].flatMap((g) => jobsOf(g, at, total / threads / 6).jobs);
  // The biggest first, so that no big one is left to run alone at the end.
  jobs.sort((a, b) => (b.work ?? 0) - (a.work ?? 0));
  log(`${jobs.length} jobs`);
  const results = await runAll(jobs, threads, log);
  const id = new Date(t0).toISOString().replace(/[-:]/g, "").slice(0, 15);
  const dir = path.join(out, id);
  const pack = new PackWriter(dir);
  const report: BuildReport = { id, seconds: 0, games: [] };
  for (const g of data.values()) {
    const parts = results.filter((r) => r.game === g.game).sort((a, b) => a.from - b.from);
    const thens = parts.flatMap((r) => (r.kind === "then" ? [r] : []));
    const nows = parts.flatMap((r) => (r.kind === "now" ? [r] : []));
    if (!thens.length || !nows.length) continue;
    const then = {
      points: thens.flatMap((r) => r.points),
      through: thens.at(-1)!.through,
      seconds: thens.reduce((n, r) => n + r.seconds, 0),
    };
    const nowR = {
      months: nows.flatMap((r) => r.months),
      seconds: nows.reduce((n, r) => n + r.seconds, 0),
    };
    const { list, names } = seriesFor(g);
    const teams = new Map<string, { name: string; first: number; last: number }>();
    for (const r of list as SeriesPlayed[])
      for (const team of r.teams) {
        const t = teams.get(team);
        if (!t) teams.set(team, { name: names.get(team) ?? "", first: r.at, last: r.at });
        else t.last = r.at;
      }
    const model = teamModelOf(true, strengthOptionsFor(g.game));
    const built = buildRatingFiles({
      game: g.game,
      model,
      built: t0,
      through: then.through,
      teams,
      series: list.length,
      asThen: then.points,
      asNow: nowR.months,
      hash: contentHash,
    });
    const before = pack.bytes;
    let bytes = 0;
    for (const f of built.files) {
      bytes += Buffer.byteLength(f.body);
      pack.put(f.key, f.body, f.manifest ? SHORT : undefined);
    }
    report.games.push({
      game: g.game,
      model,
      series: list.length,
      teams: built.manifest.teams,
      thenPoints: then.points.length,
      months: nowR.months.length,
      files: built.files.length,
      bytes,
      gzipped: pack.bytes - before,
      thenSeconds: then.seconds,
      nowSeconds: nowR.seconds,
    });
    fs.writeFileSync(
      path.join(dir, `eras-${g.game}.json`),
      JSON.stringify({ eras: built.eras, names: Object.fromEntries(names) }),
    );
  }
  pack.close();
  report.seconds = (Date.now() - t0) / 1000;
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(out, "latest.txt"), id);
  return report;
}

/**
 * The sample world's files (`sampleRatingHistory`, the same the app works out in the browser) as
 * a build of their own under `out`, for `ratings-serve` to serve to the app on the sample world
 * through the same reads as R2's (`VITE_HISTORY_URL`).
 */
export function buildSampleRatings(out: string): string {
  const id = `sample-${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}`;
  const pack = new PackWriter(path.join(out, id));
  for (const game of RATED)
    for (const [key, body] of sampleRatingHistory(game).files)
      pack.put(key, body, key.endsWith("/manifest.json") ? SHORT : undefined);
  pack.close();
  fs.writeFileSync(path.join(out, "latest.txt"), id);
  return id;
}
