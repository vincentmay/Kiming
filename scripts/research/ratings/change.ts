/**
 * Change over time (docs/research/RATINGS.md §11): does the strengths model keep up with roster
 * changes, season starts and patches, and do leagues' levels move? Same protocol as §3: settings
 * are chosen on the tuning window; the test window is read once, for the chosen ones.
 *
 *   node scripts/research/ratings/change.ts check [game]           # D: with nothing on = shipped model
 *   node scripts/research/ratings/change.ts rows <spec…> [--game g] # walk forward, keep the forecasts
 *   node scripts/research/ratings/change.ts tune <spec…>            # tuning window, against the shipped model
 *   node scripts/research/ratings/change.ts test <spec…>            # test window, once
 *   node scripts/research/ratings/change.ts diag [spec…]            # where the shipped model lags (§11.2)
 *   node scripts/research/ratings/change.ts lag <spec> <game>       # how fast a strength follows a change
 *   node scripts/research/ratings/change.ts middles <spec> <game>   # tiers' and leagues' middles, weekly
 *
 * A spec names a model by its settings, e.g. "D:h=120,brk=30/0.5,ros=0.4/0.3,lg=0.5,cross=2":
 *   h half-life (days) · sd team spread · p player spread · drift=<days>/<q> · brk=<gap>/<q>[/<pull>]
 *   ros=<share>/<q> · dates=<major|all|season>/<q>[/<pull>] · form=<days>/<q> · pre=<major|all>/<factor>
 *   lg=<league spread> · cross=<weight of maps between leagues> · open=0 (internationals may be a
 *   team's usual league, as in the first runs).
 * Steps on the logistic scale: q = 0.3 is 52 points on the familiar scale.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, DAY, GAMES, type Game, type Res, loadResults } from "./data.ts";
import { changedShare, Dynamic, type DynamicOptions } from "./dynamic.ts";
import { changeDays, loadEvents, seasonDays } from "./events.ts";
import { intervalOf, pairedDiff, rng, summarize } from "./metrics.ts";
import { type Model, type Row, walk } from "./models.ts";
import { lineupAt } from "./roster.ts";

const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
const BURN = dayOf("2025-06-01");
const TEST = dayOf("2026-03-01");
const BASE = "S:h=120,sd=1,tier=1,p=2";

const all = loadResults();
const events = loadEvents();
const byGame = new Map<Game, Res[]>(GAMES.map((g) => [g, all.filter((r) => r.game === g)]));
const fmt = (x: number, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : "–");
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const line = (cells: (string | number)[]) => console.log(`| ${cells.join(" | ")} |`);

function optionsOf(spec: string, game: Game): Partial<DynamicOptions> {
  if (!spec.startsWith("D:")) throw new Error(`Not a D: spec: ${spec}`);
  const kv: Record<string, string> = Object.fromEntries(
    spec
      .slice(2)
      .split(",")
      .filter(Boolean)
      .map((x) => x.split("=") as [string, string]),
  );
  const pair = (v: string) => v.split("/").map(Number) as [number, number];
  const days = (kind: string) =>
    kind === "season" ? seasonDays(game) : changeDays(game, kind as "major" | "all");
  const o: Partial<DynamicOptions> = {
    halfLife: Number(kv.h ?? 120),
    teamSd: Number(kv.sd ?? 1),
    playerSd: Number(kv.p ?? 2),
    tierPrior: true,
  };
  // A half-life per game: "h=lol90:cs2120:rocket-league180".
  if (kv.h?.includes(":")) {
    const per = Object.fromEntries(
      kv.h.split(":").map((x) => [x.replace(/[0-9.]+$/, ""), Number(x.match(/[0-9.]+$/)![0])]),
    );
    o.halfLife = per[game] ?? 120;
  }
  if (kv.drift) o.drift = { days: pair(kv.drift)[0], q: pair(kv.drift)[1] };
  if (kv.brk) {
    const [gap, q, pull] = kv.brk.split("/").map(Number);
    o.breakJump = { gap: gap!, q: q!, pull };
  }
  if (kv.ros) o.rosterJump = { share: pair(kv.ros)[0], q: pair(kv.ros)[1] };
  if (kv.form) o.form = { days: pair(kv.form)[0], q: pair(kv.form)[1] };
  if (kv.dates) {
    const [kind, q, pull] = kv.dates.split("/");
    o.dates = { days: days(kind!), q: Number(q), pull: pull ? Number(pull) : undefined };
  }
  if (kv.pre) {
    const [kind, f] = kv.pre.split("/");
    o.prePatch = { days: days(kind!), factor: Number(f) };
  }
  if (kv.lg)
    o.league = {
      sd: Number(kv.lg),
      cross: kv.cross ? Number(kv.cross) : undefined,
      open: kv.open !== "0",
    };
  return o;
}

const leagueOf = (r: Res) => events.get(r.key)?.league;

function dynModel(name: string, options: Partial<DynamicOptions>): Model & { model: Dynamic } {
  const model = new Dynamic(options);
  let fitted = -1;
  return {
    name,
    model,
    predict(r) {
      if (fitted !== r.day) {
        model.fit(r.day * DAY);
        fitted = r.day;
      }
      const f = model.forecast(r.a, r.b, {
        bestOf: r.bestOf,
        now: r.day * DAY,
        tier: r.tier,
        lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
      });
      const p = f.draw ? f.win / (f.win + f.loss) : f.win;
      return { p, firm: f.firm, spread: f.spread };
    },
    add(day) {
      for (const r of day)
        model.add({
          at: r.at,
          teams: [r.a, r.b],
          score: r.score,
          winner: r.winner,
          tier: r.tier,
          lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
          league: leagueOf(r),
        });
    },
  };
}

const rowsFile = (name: string, game: Game) =>
  join(DATA, "rows", `${name.replace(/[^a-z0-9]+/gi, "_")}.${game}.json`);

function rowsOf(spec: string, game: Game): Row[] {
  const file = rowsFile(spec, game);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Row[];
  if (!spec.startsWith("D:")) throw new Error(`No rows for ${spec} ${game}; run run.ts rows first`);
  const t0 = Date.now();
  const rows = walk(dynModel(spec, optionsOf(spec, game)), byGame.get(game)!, BURN);
  mkdirSync(join(DATA, "rows"), { recursive: true });
  writeFileSync(file, JSON.stringify(rows));
  process.stderr.write(`${spec} ${game} ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
  return rows;
}

const tune = (rows: Row[]) => rows.filter((r) => r.day < TEST);
const test = (rows: Row[]) => rows.filter((r) => r.day >= TEST);

function stepCheck(games: Game[]) {
  for (const game of games) {
    const base = rowsOf(BASE, game);
    const t0 = Date.now();
    const rows = walk(dynModel("D:", optionsOf("D:", game)), byGame.get(game)!, BURN);
    let worst = 0;
    for (let i = 0; i < rows.length; i++)
      worst = Math.max(worst, Math.abs(rows[i]!.p - base[i]!.p));
    console.log(
      `${game}: ${rows.length} rows (shipped ${base.length}), largest gap in a chance ${worst.toExponential(2)}, log-loss ${fmt(summarize(rows).logLoss, 6)} vs ${fmt(summarize(base).logLoss, 6)}, ${((Date.now() - t0) / 1000).toFixed(0)}s`,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Where a series stands in time for each side: back from a break, after a line-up change.

interface Context {
  /** Days since either side came back from 30+ days without play (0 = this is the first series back). */
  sinceBreak: number;
  /** Days since either side's line-up changed by 40% or more. */
  sinceRoster: number;
  /** Days since the last of the game's major changes (patch or map pool). */
  sincePatch: number;
  month: number;
  /** Whether the two sides mostly played in different leagues so far (0 unknown, 1 same, 2 different). */
  leagues: 0 | 1 | 2;
}

function contexts(game: Game): Map<string, Context> {
  const out = new Map<string, Context>();
  const lastDay = new Map<string, number>();
  const lastLineup = new Map<string, string[]>();
  const back = new Map<string, number>();
  const changed = new Map<string, number>();
  const played = new Map<string, Map<string, number>>();
  const usual = (t: string) => {
    let best: string | undefined;
    let top = 0;
    for (const [l, n] of played.get(t) ?? []) if (n > top) [best, top] = [l, n];
    return best;
  };
  const patches = changeDays(game, "major");
  for (const r of byGame.get(game)!) {
    for (const t of [r.a, r.b]) {
      const prev = lastDay.get(t);
      if (prev !== undefined && r.day - prev >= 30) back.set(t, r.day);
      const who = lineupAt(t, r.day);
      const before = lastLineup.get(t);
      if (who && before && changedShare(before, who) >= 0.4) changed.set(t, r.day);
    }
    const since = (m: Map<string, number>) =>
      Math.min(r.day - (m.get(r.a) ?? -1e9), r.day - (m.get(r.b) ?? -1e9));
    const p = patches.filter((d) => d <= r.day).at(-1);
    out.set(r.key, {
      sinceBreak: since(back),
      sinceRoster: since(changed),
      sincePatch: p === undefined ? 1e9 : r.day - p,
      month: new Date(r.at).getUTCMonth() + 1,
      leagues: !usual(r.a) || !usual(r.b) ? 0 : usual(r.a) === usual(r.b) ? 1 : 2,
    });
    for (const t of [r.a, r.b]) {
      lastDay.set(t, r.day);
      const who = lineupAt(t, r.day);
      if (who) lastLineup.set(t, who);
      const l = leagueOf(r);
      if (l) {
        const m = played.get(t) ?? new Map<string, number>();
        m.set(l, (m.get(l) ?? 0) + 1);
        played.set(t, m);
      }
    }
  }
  return out;
}

const logit = (p: number) => {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return Math.log(q / (1 - q));
};

/**
 * §9.2's form test, on a subset: does a side's surprise over its last five series (won less
 * forecast) add to the forecast? A positive weight means the model lags there.
 */
function formWeight(rows: readonly Row[], keep: (r: Row) => boolean) {
  const recent = new Map<string, number[]>();
  const xs: { x: number; f: number; y: number; week: number }[] = [];
  const sum = (t: string) => (recent.get(t) ?? []).reduce((s, v) => s + v, 0);
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j < rows.length && rows[j]!.day === rows[i]!.day) j++;
    const today = rows.slice(i, j);
    for (const r of today)
      if (keep(r)) xs.push({ x: logit(r.p), f: sum(r.a) - sum(r.b), y: r.y, week: r.week });
    for (const r of today)
      for (const [t, v] of [
        [r.a, r.y - r.p],
        [r.b, r.p - r.y],
      ] as const) {
        const list = recent.get(t) ?? [];
        list.push(v);
        if (list.length > 5) list.shift();
        recent.set(t, list);
      }
    i = j;
  }
  const fit = (set: typeof xs) => {
    let a = 1;
    let b = 0;
    for (let it = 0; it < 30; it++) {
      let ga = 0;
      let gb = 0;
      let haa = 0;
      let hab = 0;
      let hbb = 0;
      for (const { x, f, y } of set) {
        const q = 1 / (1 + Math.exp(-(a * x + b * f)));
        const w = q * (1 - q);
        ga += (y - q) * x;
        gb += (y - q) * f;
        haa += w * x * x;
        hab += w * x * f;
        hbb += w * f * f;
      }
      const det = haa * hbb - hab * hab;
      if (!det) break;
      a += (hbb * ga - hab * gb) / det;
      b += (haa * gb - hab * ga) / det;
    }
    return b;
  };
  const b = fit(xs);
  const weeks = [...new Set(xs.map((x) => x.week))];
  const byWeek = new Map(weeks.map((w) => [w, xs.filter((x) => x.week === w)]));
  const random = rng(13);
  const bs: number[] = [];
  for (let k = 0; k < 400; k++)
    bs.push(fit(weeks.flatMap(() => byWeek.get(weeks[Math.floor(random() * weeks.length)]!)!)));
  bs.sort((x, y) => x - y);
  return { n: xs.length, b, lo: bs[10]!, hi: bs[389]! };
}

type Cut = [string, (c: Context) => boolean];
const CUTS: Cut[] = [
  ["a side's first series back from 30+ days off", (c) => c.sinceBreak === 0],
  ["a side 1–30 days back from a break", (c) => c.sinceBreak >= 1 && c.sinceBreak <= 30],
  ["a side's line-up changed ≤ 30 days ago", (c) => c.sinceRoster <= 30],
  ["no break or change in 90 days", (c) => c.sinceBreak > 90 && c.sinceRoster > 90],
  ["≤ 30 days after a major patch / map-pool change", (c) => c.sincePatch <= 30],
  ["October–December", (c) => c.month >= 10],
  ["January–September", (c) => c.month < 10],
  ["teams of the same usual league", (c) => c.leagues === 1],
  ["teams of different usual leagues", (c) => c.leagues === 2],
];

/** §11.2: where the shipped model is worse, and whether recent surprise says it lags there. */
function stepDiag(specs: string[]) {
  for (const game of GAMES) {
    const ctx = contexts(game);
    const base = tune(rowsOf(BASE, game));
    console.log(`\n#### ${game}: shipped model, tuning window (2025-06-01 to 2026-02-28)\n`);
    console.log("| Cut | n | Log-loss | Form weight [95% CI] |");
    console.log("|---|---:|---:|---:|");
    for (const [label, keep] of CUTS) {
      const set = base.filter((r) => keep(ctx.get(r.key)!));
      if (set.length < 30) continue;
      const fw = formWeight(base, (r) => keep(ctx.get(r.key)!));
      line([
        label,
        set.length,
        fmt(summarize(set).logLoss),
        `${fw.b.toFixed(3)} [${fw.lo.toFixed(3)}, ${fw.hi.toFixed(3)}]`,
      ]);
    }
    console.log(`\nBy month (shipped model, log-loss, n):`);
    const months = new Map<string, Row[]>();
    for (const r of base) {
      const k = new Date(r.day * DAY).toISOString().slice(0, 7);
      months.set(k, [...(months.get(k) ?? []), r]);
    }
    console.log(
      [...months].map(([k, v]) => `${k} ${fmt(summarize(v).logLoss, 3)} (${v.length})`).join(", "),
    );
    for (const spec of specs) {
      const rows = tune(rowsOf(spec, game));
      console.log(`\n${spec} against the shipped model, tuning window, Δ log-loss [95% CI]:\n`);
      console.log("| Cut | n | Δ |");
      console.log("|---|---:|---:|");
      for (const [label, keep] of CUTS) {
        const idx = base.map((r, i) => (keep(ctx.get(r.key)!) ? i : -1)).filter((i) => i >= 0);
        if (idx.length < 30) continue;
        const d = pairedDiff(
          idx.map((i) => base[i]!),
          idx.map((i) => rows[i]!),
        );
        line([label, idx.length, `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`]);
      }
    }
  }
}

function stepTune(specs: string[], games: Game[]) {
  console.log("| Model | Game | n | Log-loss | Δ vs shipped [95% CI] | ECE |");
  console.log("|---|---|---:|---:|---:|---:|");
  const out: unknown[] = [];
  for (const spec of specs)
    for (const game of games) {
      const base = tune(rowsOf(BASE, game));
      const rows = tune(rowsOf(spec, game));
      const s = summarize(rows);
      const d = pairedDiff(base, rows);
      line([
        spec,
        game,
        s.n,
        fmt(s.logLoss),
        `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`,
        fmt(s.ece, 3),
      ]);
      out.push({ spec, game, s, d });
    }
  mkdirSync(join(DATA, "out"), { recursive: true });
  writeFileSync(join(DATA, "out", `change-tune-${Date.now()}.json`), JSON.stringify(out, null, 1));
}

function stepTest(specs: string[], games: Game[]) {
  console.log(
    "| Game | Model | n | Log-loss [95% CI] | Δ vs shipped [95% CI] | Δ vs M0 [95% CI] | Accuracy | ECE |",
  );
  console.log("|---|---|---:|---:|---:|---:|---:|---:|");
  const out: unknown[] = [];
  for (const game of games) {
    const base = test(rowsOf(BASE, game));
    const m0 = test(rowsOf("M0 production", game));
    for (const spec of [BASE, ...specs]) {
      const rows = test(rowsOf(spec, game));
      const s = summarize(rows);
      const ci = intervalOf(rows);
      const d = pairedDiff(base, rows);
      const d0 = pairedDiff(m0, rows);
      line([
        game,
        spec,
        s.n,
        `${fmt(s.logLoss)} [${fmt(ci.lo)}, ${fmt(ci.hi)}]`,
        spec === BASE ? "–" : `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`,
        `${fmt(d0.mean)} [${fmt(d0.lo)}, ${fmt(d0.hi)}]`,
        pct(s.accuracy),
        fmt(s.ece, 3),
      ]);
      out.push({ game, spec, s, ci, d, d0 });
    }
    // The cuts of §11.2, on the test window.
    const ctx = contexts(game);
    for (const spec of specs) {
      const rows = test(rowsOf(spec, game));
      for (const [label, keep] of CUTS) {
        const idx = base.map((r, i) => (keep(ctx.get(r.key)!) ? i : -1)).filter((i) => i >= 0);
        if (idx.length < 30) continue;
        const d = pairedDiff(
          idx.map((i) => base[i]!),
          idx.map((i) => rows[i]!),
        );
        out.push({ game, spec, cut: label, n: idx.length, d });
        console.log(
          `  ${game} ${spec} | ${label} | n=${idx.length} | ${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`,
        );
      }
    }
  }
  mkdirSync(join(DATA, "out"), { recursive: true });
  writeFileSync(join(DATA, "out", `change-test.json`), JSON.stringify(out, null, 1));
}

/**
 * §11.2: how fast a strength follows a change. For each team coming back from 30+ days off
 * (League's and Rocket League's off-seasons, CS2's breaks) with a line-up change of 40% or more,
 * its strength as known before each of its next series, against where it stood 150 days on
 * (the reference). The share of the eventual move already made, by days since the return.
 */
function stepLag(spec: string, game: Game) {
  const o = spec === BASE ? optionsOf("D:", game) : optionsOf(spec, game);
  const model = dynModel(spec, o);
  const traj = new Map<string, { day: number; rating: number }[]>();
  const results = byGame.get(game)!;
  let i = 0;
  while (i < results.length) {
    const day = results[i]!.day;
    let j = i;
    while (j < results.length && results[j]!.day === day) j++;
    const today = results.slice(i, j);
    model.model.fit(day * DAY);
    for (const r of today)
      for (const t of [r.a, r.b]) {
        // The side's strength as known before the series, with the line-up it fielded.
        const list = traj.get(t) ?? [];
        list.push({ day, rating: model.model.sideMean(t, day * DAY, lineupAt(t, r.day)) });
        traj.set(t, list);
      }
    model.add(today);
    i = j;
  }
  const ctx = contexts(game);
  const returns: { team: string; day: number }[] = [];
  const lastDay = new Map<string, number>();
  const lastLineup = new Map<string, string[]>();
  for (const r of results) {
    for (const t of [r.a, r.b]) {
      const prev = lastDay.get(t);
      const who = lineupAt(t, r.day);
      const before = lastLineup.get(t);
      if (
        prev !== undefined &&
        r.day - prev >= 30 &&
        r.day >= BURN &&
        (!who || !before || changedShare(before, who) >= 0.4)
      )
        returns.push({ team: t, day: r.day });
      lastDay.set(t, r.day);
      if (who) lastLineup.set(t, who);
    }
  }
  void ctx;
  const steps = [0, 14, 30, 60, 90, 120];
  const shares = steps.map(() => [] as number[]);
  let used = 0;
  const moves: number[] = [];
  for (const { team, day } of returns) {
    const list = traj.get(team)!;
    // Before the break (the last series before it), and the reference 150–210 days on.
    const before = list.filter((p) => p.day < day).at(-1);
    const ref = list.find((p) => p.day >= day + 150 && p.day <= day + 210);
    if (!before || !ref) continue;
    const move = ref.rating - before.rating;
    if (Math.abs(move) < 50 / 173.7178) continue;
    used++;
    moves.push(Math.abs(move) * 173.7178);
    steps.forEach((s, k) => {
      const at = list.filter((p) => p.day >= day && p.day <= day + s).at(-1);
      if (at) shares[k]!.push((at.rating - before.rating) / move);
    });
  }
  const median = (v: number[]) => {
    const s = [...v].sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)]! : NaN;
  };
  console.log(
    `${game} ${spec}: ${used} returns (line-up changed 40%+) with a move of 50+ points (median ${median(moves).toFixed(0)}) from before the break to day 150–210. Median share of the move made by day (0 = first series back) ${steps
      .map((s, k) => `${s}: ${pct(median(shares[k]!))}`)
      .join(", ")}`,
  );
}

/** §11.4: the tiers' and leagues' middles every week, as known then, for a chart. */
function stepMiddles(spec: string, game: Game) {
  const o = optionsOf(spec, game);
  const model = new Dynamic(o);
  const results = byGame.get(game)!;
  const names = new Map<string, string>();
  for (const e of events.values()) names.set(e.league, e.leagueName);
  const from = dayOf("2025-03-03");
  const to = results.at(-1)!.day + 1;
  const points: unknown[] = [];
  let i = 0;
  let week = 0;
  for (let day = from; day <= to; day += 7, week++) {
    while (i < results.length && results[i]!.day < day) {
      const r = results[i++]!;
      model.add({
        at: r.at,
        teams: [r.a, r.b],
        score: r.score,
        winner: r.winner,
        tier: r.tier,
        lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
        league: leagueOf(r),
      });
    }
    model.fit(day * DAY);
    const full = week % 4 === 0 || day + 7 > to;
    const leagues = model
      .leagueStrengths(false)
      .filter((l) => l.teams >= 4 && !l.open)
      .map((l) => ({
        ...l,
        name: names.get(l.league) ?? l.league,
      }));
    if (full) {
      const withDev = new Map(
        model.leagueStrengths(true).map((l) => [l.league, l.deviation] as const),
      );
      for (const l of leagues) l.deviation = withDev.get(l.league)!;
    }
    points.push({
      at: new Date(day * DAY).toISOString().slice(0, 10),
      tiers: model.middles(full),
      leagues,
    });
    process.stderr.write(`${game} ${new Date(day * DAY).toISOString().slice(0, 10)}\r`);
  }
  mkdirSync(join(DATA, "out"), { recursive: true });
  const file = join(DATA, "out", `middles-${game}-${spec.replace(/[^a-z0-9]+/gi, "_")}.json`);
  writeFileSync(file, JSON.stringify(points));
  console.log(`\nWrote ${file} (${points.length} weeks)`);
}

/** §11.5: a league is shown once the gap to the leagues' average is surer than this (points). */
const SHOW_LEAGUE = 120;

/** The error function (Abramowitz & Stegun 7.1.26), for a normal chance. */
function erf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/** §11.4: every league as of the last day, with its usual teams: the table a Leagues view would show. */
function stepLeagues(spec: string, game: Game) {
  const model = new Dynamic(optionsOf(spec, game));
  const results = byGame.get(game)!;
  const names = new Map<string, string>();
  for (const e of events.values()) names.set(e.league, e.leagueName);
  const teamName = new Map<string, string>();
  for (const line of readFileSync(join(DATA, "results.jsonl"), "utf8").split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as { teams: string[]; names: string[] };
    r.teams.forEach((t, i) => r.names[i] && teamName.set(t, r.names[i]!));
  }
  for (const r of results)
    model.add({
      at: r.at,
      teams: [r.a, r.b],
      score: r.score,
      winner: r.winner,
      tier: r.tier,
      lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
      league: leagueOf(r),
    });
  const now = (results.at(-1)!.day + 1) * DAY;
  model.fit(now);
  const members = new Map<string, { team: string; rating: number; deviation: number }[]>();
  for (const s of model.strengths()) {
    const l = model.homeLeagueOf(s.team);
    if (!l || now - s.lastPlayed > 180 * DAY) continue;
    members.set(l, [...(members.get(l) ?? []), s]);
  }
  const list = model.leagueStrengths(true).sort((a, b) => b.rating - a.rating);
  // The gate proposed in §11.5: four teams that played in the last 180 days, a sure enough gap,
  // and a league mostly played inside itself (not an ERL-wide event such as EMEA Masters).
  const settled = (l: string) => (members.get(l) ?? []).filter((s) => s.deviation < 75).length;
  const active = (l: string) => (members.get(l) ?? []).length;
  const shown = list.filter(
    (l) => !l.open && l.deviation < SHOW_LEAGUE && active(l.league) >= 4 && l.inside >= l.cross / 2,
  );
  const phi = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
  console.log(`\n${game} ${spec}, as of ${new Date(now).toISOString().slice(0, 10)}\n`);
  console.log(
    "| # | League | Middle ± dev (gap to average) | Usual tier | Teams (active / settled) | Share of its teams' maps | Maps inside / against other leagues | Chance it is above the next | Best teams |",
  );
  console.log("|---:|---|---:|---|---:|---:|---:|---:|---|");
  for (const l of list) {
    if (l.open || l.teams < 2) continue;
    const best = (members.get(l.league) ?? [])
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 3)
      .map((s) => `${teamName.get(s.team) ?? s.team} ${s.rating.toFixed(0)}`)
      .join(", ");
    const k = shown.indexOf(l);
    const next = k >= 0 ? shown[k + 1] : undefined;
    const above = next
      ? phi((l.rating - next.rating) / model.leagueGap(l.league, next.league))
      : undefined;
    line([
      k >= 0 ? k + 1 : "–",
      names.get(l.league) ?? l.league,
      `${l.rating.toFixed(0)} ± ${Number.isFinite(l.deviation) ? l.deviation.toFixed(0) : "–"}`,
      l.tier,
      `${l.teams} (${active(l.league)} / ${settled(l.league)})`,
      l.share.toFixed(2),
      `${l.inside.toFixed(0)} / ${l.cross.toFixed(0)}`,
      above === undefined ? "" : pct(above),
      best,
    ]);
  }
  console.log(
    `\nOpen events (nobody's usual league): ${list
      .filter((l) => l.open)
      .map((l) => names.get(l.league) ?? l.league)
      .join(", ")}`,
  );
  mkdirSync(join(DATA, "out"), { recursive: true });
  writeFileSync(
    join(DATA, "out", `leagues-${game}.json`),
    JSON.stringify(
      list.map((l) => ({ ...l, name: names.get(l.league) ?? l.league })),
      null,
      1,
    ),
  );
}

/**
 * §11.4: how the international events moved the leagues' middles. For each tier-S event of the
 * game (Worlds, MSI, First Stand; Majors), every league's middle the week before it began and
 * the week after it ended, against how much the middles move in any other span of that length.
 */
function stepMoves(spec: string, game: Game, top = 6) {
  const file = join(DATA, "out", `middles-${game}-${spec.replace(/[^a-z0-9]+/gi, "_")}.json`);
  const points = JSON.parse(readFileSync(file, "utf8")) as {
    at: string;
    leagues: { league: string; name: string; rating: number; deviation: number }[];
  }[];
  const byDay = points.map((p) => ({
    day: dayOf(p.at),
    map: new Map(p.leagues.map((l) => [l.name, l])),
  }));
  const last = byDay.at(-1)!;
  const names = [...last.map.values()]
    .filter((l) => Number.isFinite(l.deviation))
    .sort((a, b) => b.rating - a.rating)
    .slice(0, top)
    .map((l) => l.name);
  const intl = new Map<string, { name: string; start: number; end: number }>();
  for (const line of readFileSync(join(DATA, "tournaments.jsonl"), "utf8").split("\n")) {
    if (!line.trim()) continue;
    const { doc } = JSON.parse(line) as {
      doc: { discipline: string; name: string; tier: string; start: string; end: string };
    };
    if (doc.discipline !== game || doc.tier !== "S") continue;
    intl.set(doc.name, { name: doc.name, start: dayOf(doc.start), end: dayOf(doc.end) });
  }
  const at = (day: number) => byDay.filter((p) => p.day <= day).at(-1);
  console.log(
    `\n${game}: each league's middle against the leagues' average, its change from the week before each tier-S event to the week after (points)\n`,
  );
  console.log(`| Event | Days | ${names.join(" | ")} |`);
  console.log(`|---|---:|${names.map(() => "---:").join("|")}|`);
  const spans: number[] = [];
  for (const e of [...intl.values()].sort((a, b) => a.start - b.start)) {
    const before = at(e.start - 1);
    const after = at(e.end + 7);
    if (!before || !after || after === before || e.end + 7 > last.day) continue;
    spans.push(after.day - before.day);
    // Moves of each league against the average move of the leagues shown: only gaps matter.
    const moved = names.map((n) => {
      const a = before.map.get(n);
      const b = after.map.get(n);
      return a && b ? b.rating - a.rating : undefined;
    });
    const known = moved.filter((x): x is number => x !== undefined);
    const mean = known.reduce((s, x) => s + x, 0) / Math.max(1, known.length);
    line([
      e.name,
      after.day - before.day,
      ...moved.map((x) => (x === undefined ? "–" : (x - mean).toFixed(0))),
    ]);
  }
  // How much the same leagues move over spans of the same length with no tier-S event in them.
  const len = Math.round(spans.reduce((s, x) => s + x, 0) / Math.max(1, spans.length) / 7) * 7;
  const quiet: number[] = [];
  for (let i = 0; i < byDay.length; i++) {
    const a = byDay[i]!;
    const b = byDay.find((p) => p.day === a.day + len);
    if (!b) continue;
    if ([...intl.values()].some((e) => e.end >= a.day && e.start <= b.day)) continue;
    const moved = names
      .map((n) => {
        const x = a.map.get(n);
        const y = b.map.get(n);
        return x && y ? y.rating - x.rating : undefined;
      })
      .filter((x): x is number => x !== undefined);
    const mean = moved.reduce((s, x) => s + x, 0) / Math.max(1, moved.length);
    for (const x of moved) quiet.push(Math.abs(x - mean));
  }
  quiet.sort((x, y) => x - y);
  console.log(
    `\nSpans of ${len} days with no tier-S event: median move ${quiet[Math.floor(quiet.length / 2)]?.toFixed(0)} points, 90th percentile ${quiet[Math.floor(quiet.length * 0.9)]?.toFixed(0)} (n = ${quiet.length}).`,
  );
  // The chart's data: one line per league, weekly.
  console.log(
    `\nWeekly middles, every fourth week (points ± deviation of the gap to the average):\n`,
  );
  console.log(`| Week | ${names.join(" | ")} |`);
  console.log(`|---|${names.map(() => "---:").join("|")}|`);
  points.forEach((p, i) => {
    if (i % 4 && i !== points.length - 1) return;
    const m = new Map(p.leagues.map((l) => [l.name, l]));
    line([
      p.at,
      ...names.map((n) => {
        const l = m.get(n);
        return l
          ? `${l.rating.toFixed(0)}${Number.isFinite(l.deviation) ? ` ± ${l.deviation.toFixed(0)}` : ""}`
          : "–";
      }),
    ]);
  });
}

const args = process.argv.slice(2);
const gameFlag = args.indexOf("--game");
const games: Game[] = gameFlag >= 0 ? [args[gameFlag + 1] as Game] : GAMES;
const rest = gameFlag >= 0 ? args.filter((_, i) => i !== gameFlag && i !== gameFlag + 1) : args;
const [step, ...specs] = rest;
if (step === "check") stepCheck(specs.length ? (specs as Game[]) : games);
else if (step === "rows") for (const spec of specs) for (const game of games) rowsOf(spec, game);
else if (step === "tune") stepTune(specs, games);
else if (step === "test") stepTest(specs, games);
else if (step === "diag") stepDiag(specs);
else if (step === "lag") stepLag(specs[0]!, specs[1] as Game);
else if (step === "middles") stepMiddles(specs[0]!, specs[1] as Game);
else if (step === "leagues") stepLeagues(specs[0]!, specs[1] as Game);
else if (step === "moves") stepMoves(specs[0]!, specs[1] as Game);
else throw new Error(`Unknown step ${step}`);
