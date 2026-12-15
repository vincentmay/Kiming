/**
 * RATINGS-V2.md §4.12: how sure a side is, one block against parts added. One walk of the app's
 * own strengths (production's options, region tags, League's league part) gives each series'
 * chance twice from the same fit: with the gap's deviation from one block (since 2026-12-15) and
 * with each part's variance added (before). Each is blended with the player Elo as the site shows
 * it and scored on the tuning and test windows (§2.2, §2.3); then the chances by spread (v1 §5.1,
 * the gates `FIRM` and `UNKNOWN`) and the series of the sides that the block alone makes sure
 * enough for the table (deviation under 75, v1 §5.2).
 *
 *   RATINGS_DATA=… node spread.ts run [cs2,lol,…]      # the walks, kept as `<game>/spread.jsonl`
 *   RATINGS_DATA=… node spread.ts report [cs2,lol,…]
 *   RATINGS_DATA=… DRIFT="block + τ 50" node spread.ts drift [cs2,lol,…]   # what a chance adds
 *
 * The walk keeps the block's spread without the drift the app adds since (`DRIFT`), so that
 * `drift` can put any drift on it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PlayerElo, eloMap } from "../../../../packages/domain/src/predict/elo.ts";
import {
  DRIFT,
  FIRM,
  RECENT,
  SCALE,
  forecastOf,
} from "../../../../packages/domain/src/predict/forecast.ts";
import { strengthOptionsFor } from "../../../../packages/domain/src/predict/index.ts";
import { regionOf } from "../../../../packages/domain/src/predict/regions.ts";
import { seriesOutcome } from "../../../../packages/domain/src/predict/series.ts";
import { blendOutcome } from "../../../../packages/domain/src/predict/shown.ts";
import { Strengths } from "../../../../packages/domain/src/predict/strength.ts";
import { DATA, type Game } from "../data.ts";
import { type Scored, pairedDiff, summarize } from "../metrics.ts";
import {
  ALL_GAMES,
  DAY,
  GAME_NAME,
  REACH_DAYS,
  type Res2,
  TEST_FROM,
  TEST_TO,
  TUNE_FROM,
  ci,
  fmt,
  lineupAt,
  ofGame,
} from "./common.ts";
import { rowsFor } from "./core.ts";
import { slopeCI } from "./scale.ts";

/** The table's gate (`SETTLED` in table.ts). */
const SETTLED = 75;

interface Walked {
  key: string;
  day: number;
  week: number;
  y: number;
  /** The strengths' chance with the block's spread, and with the parts' variances added. */
  p: number;
  pOld: number;
  spread: number;
  spreadOld: number;
  firm: boolean;
  firmOld: boolean;
  /** Each side's deviation, block and added. */
  dev: [number, number];
  devOld: [number, number];
  /** The gap of the two sides' means (logistic scale), the series' length, days since either last played. */
  d: number;
  bestOf: number;
  away: number;
  /** The domain's player Elo (with the line-up fallback of 2026-12-15). */
  elo: number;
  seen: [number, number];
}

const file = (g: Game) => join(DATA, "v2rows", g, "spread.jsonl");

const asSeries = (r: Res2) => ({
  at: r.at,
  teams: [r.a, r.b] as const,
  score: r.score,
  winner: r.winner,
  tier: r.tier,
  lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)] as const,
});

type Part = { kind: "team" | "region" | "player"; at: number; share: number };
interface Inside {
  recs: { at: number }[];
  hGamma: Float64Array;
  hRegion: Float64Array;
  hBeta: Float64Array;
  teams: Map<string, number>;
  lastPlayed: number[];
  sideParts(
    team: string,
    lineup?: readonly string[],
    tier?: string,
  ): { mean: number; unseen: number; parts: Part[] };
  side(team: string, lineup?: readonly string[], tier?: string): { variance: number };
}

function run(g: Game) {
  const t0 = Date.now();
  const all = ofGame(g);
  const model = new Strengths(strengthOptionsFor(g));
  const m = model as unknown as Inside;
  const elo = new PlayerElo();
  const seen = new Map<string, number>();
  const rows: Walked[] = [];
  const feedFrom = TUNE_FROM - 800;
  let pruned = -Infinity;
  let i = 0;
  while (i < all.length) {
    const day = all[i]!.day;
    let j = i;
    while (j < all.length && all[j]!.day === day) j++;
    const today = all.slice(i, j);
    if (day >= TUNE_FROM && day < TEST_TO) {
      const now = day * DAY;
      if (now - pruned > 30 * DAY) {
        m.recs = m.recs.filter((x) => x.at >= now - REACH_DAYS * DAY);
        pruned = now;
      }
      model.fit(now);
      for (const r of today) {
        if (r.winner === undefined) continue;
        const lus = [lineupAt(r.a, r.day), lineupAt(r.b, r.day)] as const;
        const withDrift = model.forecast(r.a, r.b, {
          bestOf: r.bestOf,
          now,
          tier: r.tier,
          lineups: lus,
        });
        // The block's spread alone, as before the drift was added (`DRIFT`).
        const block = Math.sqrt(Math.max(0, withDrift.spread ** 2 - 2 * DRIFT ** 2));
        // Before 2026-12-15: each part's own curvature inverted alone, the variances added.
        const pa = m.sideParts(r.a, lus[0], r.tier);
        const pb = m.sideParts(r.b, lus[1], r.tier);
        const added = (s: typeof pa) =>
          s.unseen +
          s.parts.reduce(
            (v, p) =>
              v +
              (p.share * p.share) /
                (p.kind === "team"
                  ? m.hGamma[p.at]!
                  : p.kind === "region"
                    ? m.hRegion[p.at]!
                    : m.hBeta[p.at]!),
            0,
          );
        const devOld: [number, number] = [
          SCALE * Math.sqrt(added(pa)),
          SCALE * Math.sqrt(added(pb)),
        ];
        const away = (team: string) => {
          const t = m.teams.get(team);
          return t === undefined ? Infinity : now - m.lastPlayed[t]!;
        };
        const o = forecastOf(
          { rating: 1500 + SCALE * pa.mean, deviation: devOld[0] },
          { rating: 1500 + SCALE * pb.mean, deviation: devOld[1] },
          r.bestOf,
          { unit: "map", firm: FIRM, recent: RECENT },
          { a: away(r.a), b: away(r.b) },
        );
        const f = forecastOf(
          { rating: 1500 + SCALE * pa.mean, deviation: 0 },
          { rating: 1500 + SCALE * pb.mean, deviation: 0 },
          r.bestOf,
          { unit: "map", firm: FIRM, recent: RECENT, spread: block },
          { a: away(r.a), b: away(r.b) },
        );
        const s = asSeries(r);
        const gap =
          elo.sideOf(r.a, s.lineups[0] ?? [`team:${r.a}`]) -
          elo.sideOf(r.b, s.lineups[1] ?? [`team:${r.b}`]);
        const e = seriesOutcome(eloMap(gap), r.bestOf);
        const share = (x: { win: number; loss: number; draw: number }) =>
          x.draw ? x.win / (x.win + x.loss) : x.win;
        rows.push({
          key: r.key,
          day,
          week: Math.floor((day + 3) / 7),
          y: r.winner === 0 ? 1 : 0,
          p: share(f),
          pOld: share(o),
          spread: f.spread,
          spreadOld: o.spread,
          firm: f.firm,
          firmOld: o.firm,
          dev: [
            SCALE * Math.sqrt(m.side(r.a, lus[0], r.tier).variance),
            SCALE * Math.sqrt(m.side(r.b, lus[1], r.tier).variance),
          ],
          devOld,
          d: pa.mean - pb.mean,
          bestOf: r.bestOf,
          away: Math.max(away(r.a), away(r.b)) / DAY,
          elo: share(e),
          seen: [seen.get(r.a) ?? 0, seen.get(r.b) ?? 0],
        });
      }
    }
    for (const r of today) {
      if (day >= feedFrom)
        model.add({
          ...asSeries(r),
          ...(g === "lol" && r.league ? { league: r.league } : {}),
          ...(regionOf(r.label) ? { region: regionOf(r.label) } : {}),
        });
      elo.add(asSeries(r));
      seen.set(r.a, (seen.get(r.a) ?? 0) + 1);
      seen.set(r.b, (seen.get(r.b) ?? 0) + 1);
    }
    i = j;
  }
  mkdirSync(join(DATA, "v2rows", g), { recursive: true });
  writeFileSync(file(g), rows.map((r) => JSON.stringify(r)).join("\n"));
  console.error(`${g}: ${rows.length} rows in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

const load = (g: Game): Walked[] =>
  readFileSync(file(g), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Walked);

/** The site's chance: the strengths' and the Elo's blended on the log-odds (§4.11). */
const blend = (p: number, e: number) =>
  blendOutcome({ win: p, draw: 0, loss: 1 - p }, { win: e, draw: 0, loss: 1 - e }).win;

type Scorable = Scored & { week: number };
const scored = (rows: readonly Walked[], p: (r: Walked) => number): Scorable[] =>
  rows.map((r) => ({ key: r.key, y: r.y, p: p(r), week: r.week, day: r.day }) as Scorable);

const slope = (rows: Scorable[]) => {
  const s = slopeCI(rows as never);
  return `${s.b.toFixed(2)} [${s.lo.toFixed(2)}, ${s.hi.toFixed(2)}]`;
};

function report(games: Game[]) {
  const windows = [
    ["Tuning 2022–2024", TUNE_FROM, TEST_FROM],
    ["Test 2025-01 to 2026-11", TEST_FROM, TEST_TO],
  ] as const;
  // The "before" reproduced: the research's cached rows of the same model (`bx:ra=0.5`).
  console.log("\n#### The walk against the research's cached rows (before)\n");
  console.log("| Game | Rows | max Δp, added spread vs `bx:ra=0.5` | max Δp, Elo vs `pelo:k=24` |");
  console.log("|---|--:|--:|--:|");
  const peloOf = new Map<Game, Map<string, number>>();
  for (const g of games) {
    const w = load(g);
    const research = new Map(
      rowsFor(g, g === "lol" ? "bx:lg=1.5,ra=0.5" : "bx:ra=0.5").map((r) => [r.key, r.p]),
    );
    const pelo = new Map(rowsFor(g, "pelo:k=24").map((r) => [r.key, r.p]));
    peloOf.set(g, pelo);
    let ds = 0;
    let de = 0;
    for (const r of w) {
      ds = Math.max(ds, Math.abs(r.pOld - (research.get(r.key) ?? NaN)));
      de = Math.max(de, Math.abs(r.elo - (pelo.get(r.key) ?? NaN)));
    }
    console.log(
      `| ${GAME_NAME[g]} | ${w.length} | ${ds.toExponential(1)} | ${de.toExponential(1)} |`,
    );
  }

  for (const [name, from, to] of windows) {
    console.log(`\n#### ${name}: the site's chance (blend), before and after\n`);
    console.log(
      "| Game | n | Log-loss before | after | Δ after − before [95% CI] | of which the spread [95% CI] | Brier before / after | ECE before / after | Slope before [95% CI] | Slope after [95% CI] |",
    );
    console.log("|---|--:|--:|--:|---|---|---|---|---|---|");
    for (const g of games) {
      const w = load(g).filter((r) => r.day >= from && r.day < to);
      const pelo = peloOf.get(g)!;
      const before = scored(w, (r) => blend(r.pOld, pelo.get(r.key) ?? r.elo));
      const spreadOnly = scored(w, (r) => blend(r.p, pelo.get(r.key) ?? r.elo));
      const after = scored(w, (r) => blend(r.p, r.elo));
      const sb = summarize(before);
      const sa = summarize(after);
      console.log(
        `| ${GAME_NAME[g]} | ${w.length} | ${fmt(sb.logLoss)} | ${fmt(sa.logLoss)} | ${ci(pairedDiff(before, after))} | ${ci(pairedDiff(before, spreadOnly))} | ${fmt(sb.brier)} / ${fmt(sa.brier)} | ${fmt(sb.ece, 3)} / ${fmt(sa.ece, 3)} | ${slope(before)} | ${slope(after)} |`,
      );
    }
  }

  const test = games.flatMap((g) => load(g).filter((r) => r.day >= TEST_FROM && r.day < TEST_TO));
  const bands = [0, 40, 80, 120, 160, 200, 280, Infinity];
  for (const [name, spreadOf, pOf] of [
    ["after (block)", (r: Walked) => r.spread, (r: Walked) => blend(r.p, r.elo)],
    ["before (added)", (r: Walked) => r.spreadOld, (r: Walked) => blend(r.pOld, r.elo)],
  ] as const) {
    console.log(`\n#### Test window, all games: the chance by spread, ${name}\n`);
    console.log(
      "| Spread (points) | n | Favourite's chance said | Favourite won | Log-loss | Slope [95% CI] |",
    );
    console.log("|---|--:|--:|--:|--:|---|");
    for (let k = 0; k + 1 < bands.length; k++) {
      const part = test.filter((r) => spreadOf(r) >= bands[k]! && spreadOf(r) < bands[k + 1]!);
      if (part.length < 30) continue;
      const s = scored(part, pOf);
      let said = 0;
      let won = 0;
      for (const x of s) {
        const fav = x.p >= 0.5;
        said += fav ? x.p : 1 - x.p;
        won += fav ? x.y : 1 - x.y;
      }
      const label =
        bands[k + 1] === Infinity ? `${bands[k]} and more` : `${bands[k]}–${bands[k + 1]}`;
      console.log(
        `| ${label} | ${part.length} | ${((100 * said) / part.length).toFixed(1)}% | ${((100 * won) / part.length).toFixed(1)}% | ${fmt(summarize(s).logLoss)} | ${slope(s)} |`,
      );
    }
  }

  console.log(
    "\n#### Test window: series between two sides under the table's gate (deviation < 75)\n",
  );
  console.log(
    "| Game | Sure both ways: n | log-loss | slope [95% CI] | A side sure only by the block: n | log-loss | slope [95% CI] | its series before (median) |",
  );
  console.log("|---|--:|--:|---|--:|--:|---|--:|");
  for (const g of games) {
    const w = load(g).filter(
      (r) => r.day >= TEST_FROM && r.day < TEST_TO && r.dev[0] < SETTLED && r.dev[1] < SETTLED,
    );
    const both = w.filter((r) => r.devOld[0] < SETTLED && r.devOld[1] < SETTLED);
    const fresh = w.filter((r) => r.devOld[0] >= SETTLED || r.devOld[1] >= SETTLED);
    const seenFresh = fresh
      .flatMap((r) => [0, 1].filter((s) => r.devOld[s]! >= SETTLED).map((s) => r.seen[s]!))
      .sort((x, y) => x - y);
    const p = (r: Walked) => blend(r.p, r.elo);
    const sb = scored(both, p);
    const sf = scored(fresh, p);
    console.log(
      `| ${GAME_NAME[g]} | ${both.length} | ${fmt(summarize(sb).logLoss)} | ${slope(sb)} | ${fresh.length} | ${fresh.length ? fmt(summarize(sf).logLoss) : "–"} | ${fresh.length >= 30 ? slope(sf) : "–"} | ${seenFresh[Math.floor(seenFresh.length / 2)] ?? "–"} |`,
    );
  }
}

/**
 * `drift`: what the forecast's spread should hold beyond the fit's own (the block). The fit is a
 * weighted batch: it has no term for how much a side changes between its maps and the next
 * series, which a state-space model carries as process noise (Glickman 1999's c, Herbrich et al.
 * 2007's τ, Knorr-Held 2000). Three forms, each one number for all games, chosen on tuning:
 * none; a constant τ (spread² = block² + 2τ², a τ per side); a factor κ on the block (a
 * temperature, as the added parts were in effect). Scored as the site shows it (the blend).
 */
function drift(games: Game[]) {
  const pAt = (r: Walked, spread: number) => {
    const f = forecastOf(
      { rating: 1500 + SCALE * r.d, deviation: 0 },
      { rating: 1500, deviation: 0 },
      r.bestOf,
      { unit: "map", spread },
    );
    return f.draw ? f.win / (f.win + f.loss) : f.win;
  };
  const rows = new Map(games.map((g) => [g, load(g)] as const));
  const forms: [string, (r: Walked) => number][] = [
    ["before (parts added)", (r) => r.spreadOld],
    ["block", (r) => r.spread],
    ...[20, 30, 40, 50, 60, 70, 80, 100].map(
      (t) =>
        [`block + τ ${t}`, (r: Walked) => Math.hypot(r.spread, t * Math.SQRT2)] as [
          string,
          (r: Walked) => number,
        ],
    ),
    ...[1.1, 1.2, 1.3, 1.4, 1.5].map(
      (k) => [`block × ${k}`, (r: Walked) => r.spread * k] as [string, (r: Walked) => number],
    ),
  ];
  const ll = (x: Scorable[]) => summarize(x).logLoss;
  const window = (from: number, to: number) => (r: Walked) => r.day >= from && r.day < to;
  const scoreOf = (g: Game, keep: (r: Walked) => boolean, spreadOf: (r: Walked) => number) =>
    scored(rows.get(g)!.filter(keep), (r) => blend(pAt(r, spreadOf(r)), r.elo));
  // The reproduction: pAt with the walk's own spread gives the walk's chance.
  let gap = 0;
  for (const w of rows.values())
    for (const r of w.slice(0, 2000)) gap = Math.max(gap, Math.abs(pAt(r, r.spread) - r.p));
  console.log(`max |p recomputed − p walked|: ${gap.toExponential(1)}\n`);
  console.log(
    `| Spread | Tuning log-loss, all series | mean of games | ${games.map((g) => GAME_NAME[g]).join(" | ")} |`,
  );
  console.log(`|---|--:|--:|${games.map(() => "--:").join("|")}|`);
  const tune = window(TUNE_FROM, TEST_FROM);
  for (const [name, sp] of forms) {
    const each = games.map((g) => scoreOf(g, tune, sp));
    const per = each.map(ll);
    console.log(
      `| ${name} | ${fmt(ll(each.flat()), 5)} | ${fmt(per.reduce((a, b) => a + b, 0) / per.length)} | ${per.map((x) => fmt(x)).join(" | ")} |`,
    );
  }
  const chosen = process.env.DRIFT;
  if (!chosen) return;
  const pick = forms.find(([n]) => n === chosen)![1];
  const test = window(TEST_FROM, TEST_TO);
  console.log(`\nTest window: ${chosen} against before and the block alone\n`);
  console.log(
    "| Game | n | Before | Block | Chosen | Δ chosen − before [95% CI] | Δ chosen − block [95% CI] | Slope before | Slope chosen [95% CI] | ECE before / chosen |",
  );
  console.log("|---|--:|--:|--:|--:|---|---|---|---|---|");
  for (const g of games) {
    const b = scoreOf(g, test, (r) => r.spreadOld);
    const k = scoreOf(g, test, (r) => r.spread);
    const c = scoreOf(g, test, pick);
    console.log(
      `| ${GAME_NAME[g]} | ${c.length} | ${fmt(ll(b))} | ${fmt(ll(k))} | ${fmt(ll(c))} | ${ci(pairedDiff(b, c))} | ${ci(pairedDiff(k, c))} | ${slope(b)} | ${slope(c)} | ${fmt(summarize(b).ece, 3)} / ${fmt(summarize(c).ece, 3)} |`,
    );
  }
}

if (import.meta.main) {
  const [cmd, list] = process.argv.slice(2);
  const games = (list?.split(",") as Game[] | undefined) ?? ALL_GAMES;
  if (cmd === "run") for (const g of games) if (process.env.FORCE || !existsSync(file(g))) run(g);
  if (cmd === "report") report(games);
  if (cmd === "drift") drift(games);
}
