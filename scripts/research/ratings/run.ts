/**
 * The ratings study's experiments (docs/research/RATINGS.md). Each step prints Markdown and
 * keeps its numbers in `<data>/out/<step>.json`.
 *
 *   node scripts/research/ratings/run.ts tune      # §4: every variant, scored on the tuning window
 *   node scripts/research/ratings/run.ts test      # §6: the chosen models, scored once on the test window
 *   node scripts/research/ratings/run.ts gate      # §5: which series a chance can be shown for
 *
 * The windows were fixed before any model was run (§3.2): results before BURN only teach the
 * models; TUNE chooses among variants; TEST is looked at once, for the chosen ones.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, DAY, GAMES, type Game, type Res, loadResults } from "./data.ts";
import { type Scored, intervalOf, pairedDiff, reliability, rng, summarize } from "./metrics.ts";
import {
  type Model,
  type Row,
  bradleyTerry,
  elo,
  ladderModel,
  production,
  strengthModel,
  stretched,
  walk,
} from "./models.ts";
import { lineupAt, rosterModel } from "./roster.ts";

const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
export const BURN = dayOf("2025-06-01");
export const TEST = dayOf("2026-03-01");

const all = loadResults();
const byGame = new Map<Game, Res[]>(GAMES.map((g) => [g, all.filter((r) => r.game === g)]));

type Factory = () => Model;

/**
 * A strengths model named by its settings: "S:h=120,sd=1.5,tier=1,p=0.5,w=c.75d.5,firm=160"
 * (half-life in days, team spread, tier middles on or off, player spread with line-ups, tier
 * weights).
 */
function strengthFactory(name: string): Factory | undefined {
  if (!name.startsWith("S:")) return undefined;
  const kv = Object.fromEntries(
    name
      .slice(2)
      .split(",")
      .map((x) => x.split("=") as [string, string]),
  );
  const weights: Record<string, number> = {};
  for (const [, t, w] of (kv.w ?? "").matchAll(/([sabcd])([0-9.]+)/g)) weights[t!] = Number(w);
  const players = Number(kv.p ?? 0);
  return () =>
    strengthModel(
      name,
      {
        halfLife: Number(kv.h ?? 120),
        teamSd: Number(kv.sd ?? 1.5),
        tierPrior: kv.tier === "1",
        playerSd: players,
        tierWeight: weights,
        firm: Number(kv.firm ?? 160),
      },
      players > 0 ? lineupAt : undefined,
    );
}

function rowsOf(factory: Factory, game: Game): Row[] {
  return walk(factory(), byGame.get(game)!, BURN);
}

const tune = (rows: Row[]) => rows.filter((r) => r.day < TEST);
const test = (rows: Row[]) => rows.filter((r) => r.day >= TEST);

const fmt = (x: number, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : "–");
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

function save(step: string, data: unknown) {
  const dir = join(DATA, "out");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${step}.json`), JSON.stringify(data, null, 1));
}

/** Every variant the study tries, by name (§4). */
export const VARIANTS: Record<string, Factory> = {
  "M0 production": production,
  // §4.2 unit
  "G series weekly": () => ladderModel("G series weekly", { unit: "series", prior: "flat" }),
  "G map weekly": () => ladderModel("G map weekly", { unit: "map", prior: "flat" }),
  // §4.4 period length and τ
  ...Object.fromEntries(
    [1, 3, 14, 28].map((d) => [
      `G map ${d}d`,
      () => ladderModel(`G map ${d}d`, { unit: "map", prior: "flat", periodDays: d }),
    ]),
  ),
  ...Object.fromEntries(
    [0.2, 0.3, 0.8, 1.2].map((t) => [
      `G map tau ${t}`,
      () => ladderModel(`G map tau ${t}`, { unit: "map", prior: "flat", tau: t }),
    ]),
  ),
  // §4.6 newcomers
  ...Object.fromEntries(
    [150, 200, 250, 300].map((s) => [
      `G map start ${s}`,
      () => ladderModel(`G map start ${s}`, { unit: "map", prior: "flat", startDeviation: s }),
    ]),
  ),
  "G map tier prior": () => ladderModel("G map tier prior", { unit: "map", prior: "tier" }),
  ...Object.fromEntries(
    [200, 250, 300].map((s) => [
      `G map tier prior ${s}`,
      () => ladderModel(`G map tier prior ${s}`, { unit: "map", prior: "tier", startDeviation: s }),
    ]),
  ),
  // §4.3 tiers
  "G map tier weights 1/.75/.5": () =>
    ladderModel("G map tier weights 1/.75/.5", {
      unit: "map",
      prior: "flat",
      tierWeight: { c: 0.75, d: 0.5 },
    }),
  "G map tier weights 1/.5/.25": () =>
    ladderModel("G map tier weights 1/.5/.25", {
      unit: "map",
      prior: "flat",
      tierWeight: { b: 0.75, c: 0.5, d: 0.25 },
    }),
  // §4.2 Elo, FiveThirtyEight style
  ...Object.fromEntries(
    [16, 32, 48].flatMap((k) => [
      [`Elo series K${k}`, () => elo({ name: `Elo series K${k}`, k, unit: "series" })],
      [
        `Elo series MoV K${k}`,
        () => elo({ name: `Elo series MoV K${k}`, k, unit: "series", mov: true }),
      ],
      [`Elo map K${k / 2}`, () => elo({ name: `Elo map K${k / 2}`, k: k / 2, unit: "map" })],
    ]),
  ),
  // §4.5 Bradley–Terry with forgetting
  ...Object.fromEntries(
    [90, 180, 365].flatMap((h) =>
      [0.75, 1.5].map((s) => [
        `BT h${h} sd${s}`,
        () => bradleyTerry({ name: `BT h${h} sd${s}`, halfLife: h, priorSd: s }),
      ]),
    ),
  ),
  // §4.7 rosters
  "G map tier prior + roster": () =>
    rosterModel("G map tier prior + roster", { unit: "map", prior: "tier" }, {}),
};

function tableOf(results: { name: string; game: Game; s: ReturnType<typeof summarize> }[]) {
  const out = [
    "| Model | Game | n | Log-loss | Brier | Accuracy | ECE |",
    "|---|---|---:|---:|---:|---:|---:|",
  ];
  for (const { name, game, s } of results)
    out.push(
      `| ${name} | ${game} | ${s.n} | ${fmt(s.logLoss)} | ${fmt(s.brier)} | ${pct(s.accuracy)} | ${fmt(s.ece, 3)} |`,
    );
  return out.join("\n");
}

async function stepTune(names: string[]) {
  const results: { name: string; game: Game; s: ReturnType<typeof summarize> }[] = [];
  for (const name of names) {
    const factory = VARIANTS[name] ?? strengthFactory(name);
    if (!factory) throw new Error(`No variant ${name}`);
    for (const game of GAMES) {
      const t0 = Date.now();
      const rows = tune(rowsOf(factory, game));
      results.push({ name, game, s: summarize(rows) });
      process.stderr.write(`${name} ${game} ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
    }
  }
  console.log(tableOf(results));
  save(`tune-${Date.now()}`, results);
}

/** The chosen models against M0 on the test window, with intervals (§6). */
async function stepTest(names: string[], stretch?: Record<Game, number>) {
  const out: Record<string, unknown>[] = [];
  const lines = [
    "| Game | Model | n | Log-loss [95% CI] | Δ vs M0 [95% CI] | Brier | Accuracy | ECE |",
    "|---|---|---:|---:|---:|---:|---:|---:|",
  ];
  for (const game of GAMES) {
    const base = test(rowsOf(VARIANTS["M0 production"]!, game));
    for (const name of names) {
      let factory = (VARIANTS[name] ?? strengthFactory(name))!;
      if (stretch && name !== "M0 production") {
        const f = factory;
        factory = () => stretched(f(), stretch[game], `${name} stretched`);
      }
      const rows = name === "M0 production" ? base : test(rowsOf(factory, game));
      const s = summarize(rows);
      const ci = intervalOf(rows);
      const d = pairedDiff(base, rows);
      lines.push(
        `| ${game} | ${name} | ${s.n} | ${fmt(s.logLoss)} [${fmt(ci.lo)}, ${fmt(ci.hi)}] | ${name === "M0 production" ? "–" : `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`} | ${fmt(s.brier)} | ${pct(s.accuracy)} | ${fmt(s.ece, 3)} |`,
      );
      out.push({ game, name, s, ci, d, reliability: reliability(rows) });
    }
  }
  console.log(lines.join("\n"));
  save("test", out);
}

/** One variant on one game in the tuning window, cut every way (§4.1). */
function stepInspect(name: string, game: Game) {
  const rows = tune(rowsOf((VARIANTS[name] ?? strengthFactory(name))!, game));
  const cut = (label: string, keep: (r: Row) => boolean) => {
    const s = summarize(rows.filter(keep));
    console.log(
      `${label.padEnd(28)} n=${String(s.n).padStart(6)} ll=${fmt(s.logLoss)} brier=${fmt(s.brier)} acc=${pct(s.accuracy)} ece=${fmt(s.ece, 3)}`,
    );
  };
  cut("all", () => true);
  cut("firm", (r) => r.firm);
  cut("not firm", (r) => !r.firm);
  for (const t of ["s", "a", "b", "c", "d"]) cut(`tier ${t}`, (r) => r.tier === t);
  for (const b of [1, 2, 3, 5, 7]) cut(`best of ${b}`, (r) => r.bestOf === b);
  cut("both seen ≥ 20", (r) => r.seenA >= 20 && r.seenB >= 20);
  cut("one side seen < 5", (r) => Math.min(r.seenA, r.seenB) < 5);
  console.log("reliability (favourite's chance → won)");
  for (const b of reliability(rows))
    console.log(`  ${pct(b.from)}–${pct(b.to)} n=${b.n} said ${pct(b.said)} won ${pct(b.won)}`);
}

/** Where a model's forecasts are kept once worked out, so that the report reads them again. */
const rowsFile = (name: string, game: Game) =>
  join(DATA, "rows", `${name.replace(/[^a-z0-9]+/gi, "_")}.${game}.json`);

/** Work out and keep one model's forecasts for every game, from BURN to the end. */
function stepRows(name: string) {
  const factory = (VARIANTS[name] ?? strengthFactory(name))!;
  mkdirSync(join(DATA, "rows"), { recursive: true });
  for (const game of GAMES) {
    const t0 = Date.now();
    writeFileSync(rowsFile(name, game), JSON.stringify(rowsOf(factory, game)));
    process.stderr.write(`${name} ${game} ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
  }
}

const read = (name: string, game: Game): Row[] =>
  JSON.parse(readFileSync(rowsFile(name, game), "utf8")) as Row[];

const logit = (p: number) => {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return Math.log(q / (1 - q));
};

/** Platt scaling: the stretch of the log-odds that fits a set of forecasts best (§4.8). */
function stretchOf(rows: readonly Row[]): number {
  let a = 1;
  for (let it = 0; it < 50; it++) {
    let g = 0;
    let h = 0;
    for (const r of rows) {
      const x = logit(r.p);
      const q = 1 / (1 + Math.exp(-a * x));
      g += (r.y - q) * x;
      h += q * (1 - q) * x * x;
    }
    a += g / h;
  }
  return a;
}
const stretch = (rows: readonly Row[], a: number): Row[] =>
  rows.map((r) => ({ ...r, p: 1 / (1 + Math.exp(-a * logit(r.p))) }));

/**
 * Form (§9.2): does how a team did against the forecasts in its last few series tell more than
 * its strength? For each series, each side's surprise over its previous `n` series (won less
 * forecast), and a logistic fit of the result on the forecast's log-odds and the gap in form.
 */
function formTest(rows: readonly Row[], n = 5) {
  const recent = new Map<string, number[]>();
  const xs: { x: number; f: number; y: number; week: number }[] = [];
  const sum = (t: string) => (recent.get(t) ?? []).reduce((s, v) => s + v, 0);
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j < rows.length && rows[j]!.day === rows[i]!.day) j++;
    const today = rows.slice(i, j);
    for (const r of today) xs.push({ x: logit(r.p), f: sum(r.a) - sum(r.b), y: r.y, week: r.week });
    for (const r of today)
      for (const [t, v] of [
        [r.a, r.y - r.p],
        [r.b, r.p - r.y],
      ] as const) {
        const list = recent.get(t) ?? [];
        list.push(v);
        if (list.length > n) list.shift();
        recent.set(t, list);
      }
    i = j;
  }
  // Newton's method for y ~ σ(a·x + b·f).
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
      a += (hbb * ga - hab * gb) / det;
      b += (haa * gb - hab * ga) / det;
    }
    return { a, b };
  };
  const whole = fit(xs);
  const weeks = [...new Set(xs.map((x) => x.week))];
  const byWeek = new Map(weeks.map((w) => [w, xs.filter((x) => x.week === w)]));
  const random = rng(13);
  const bs: number[] = [];
  for (let k = 0; k < 400; k++) {
    const sample = weeks.flatMap(() => byWeek.get(weeks[Math.floor(random() * weeks.length)]!)!);
    bs.push(fit(sample).b);
  }
  bs.sort((x, y) => x - y);
  return { ...whole, lo: bs[10]!, hi: bs[389]! };
}

const line = (cells: (string | number)[]) => console.log(`| ${cells.join(" | ")} |`);

/** The report on the test window: every number the study quotes from it (§5, §6, §9). */
function stepReport(names: string[]) {
  const chosen = names.at(-1)!;
  const out: Record<string, unknown> = {};
  console.log("### Test window: every decided series from 2026-03-01\n");
  console.log(
    "| Game | Model | n | Log-loss [95% CI] | Δ vs M0 [95% CI] | Brier | Accuracy | ECE |",
  );
  console.log("|---|---|---:|---:|---:|---:|---:|---:|");
  for (const game of GAMES) {
    const base = test(read("M0 production", game));
    for (const name of names) {
      const rows = test(read(name, game));
      const s = summarize(rows);
      const ci = intervalOf(rows);
      const d = pairedDiff(base, rows);
      line([
        game,
        name,
        s.n,
        `${fmt(s.logLoss)} [${fmt(ci.lo)}, ${fmt(ci.hi)}]`,
        name === "M0 production" ? "–" : `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`,
        fmt(s.brier),
        pct(s.accuracy),
        fmt(s.ece, 3),
      ]);
      out[`${game}|${name}`] = { s, ci, d };
    }
  }

  console.log("\n### Tuning window, same models\n");
  console.log("| Game | Model | n | Log-loss | Δ vs M0 [95% CI] | Accuracy | ECE |");
  console.log("|---|---|---:|---:|---:|---:|---:|");
  for (const game of GAMES) {
    const base = tune(read("M0 production", game));
    for (const name of names) {
      const rows = tune(read(name, game));
      const s = summarize(rows);
      const d = pairedDiff(base, rows);
      line([
        game,
        name,
        s.n,
        fmt(s.logLoss),
        name === "M0 production" ? "–" : `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`,
        pct(s.accuracy),
        fmt(s.ece, 3),
      ]);
    }
  }

  console.log(`\n### Which series get a chance: M0's gate against the new spread (test window)\n`);
  console.log("| Game | Gate | Shown | Log-loss shown | Accuracy shown | ECE shown |");
  console.log("|---|---|---:|---:|---:|---:|");
  for (const game of GAMES) {
    const m0 = test(read("M0 production", game));
    const s0 = summarize(m0.filter((r) => r.firm));
    line([
      game,
      "M0: both deviations < 110",
      pct(s0.n / m0.length),
      fmt(s0.logLoss),
      pct(s0.accuracy),
      fmt(s0.ece, 3),
    ]);
    const rows = test(read(chosen, game));
    for (const limit of [120, 160, 200, 250, Infinity]) {
      const s = summarize(rows.filter((r) => (r.spread ?? Infinity) < limit || limit === Infinity));
      line([
        game,
        `new: spread < ${limit === Infinity ? "∞ (all)" : limit}`,
        pct(s.n / rows.length),
        fmt(s.logLoss),
        pct(s.accuracy),
        fmt(s.ece, 3),
      ]);
    }
  }

  console.log(`\n### Calibration by how unsure the forecast is (test window, all games)\n`);
  console.log("| Spread (points) | n | Mean favourite's chance | Favourite won | Log-loss |");
  console.log("|---|---:|---:|---:|---:|");
  const every = GAMES.flatMap((g) => test(read(chosen, g)));
  for (const [lo, hi] of [
    [0, 80],
    [80, 120],
    [120, 160],
    [160, 200],
    [200, 280],
    [280, 1000],
  ] as const) {
    const set = every.filter((r) => (r.spread ?? 0) >= lo && (r.spread ?? 0) < hi);
    if (!set.length) continue;
    const fav = set.reduce((s, r) => s + Math.max(r.p, 1 - r.p), 0) / set.length;
    const won = set.reduce((s, r) => s + (r.p >= 0.5 === (r.y === 1) ? 1 : 0), 0) / set.length;
    line([`${lo}–${hi}`, set.length, pct(fav), pct(won), fmt(summarize(set).logLoss)]);
  }

  console.log(`\n### Reliability on the test window (favourite's chance → how often it won)`);
  for (const game of GAMES) {
    console.log(
      `\n${game}\n\n| Bin | M0 n | M0 said | M0 won | new n | new said | new won |\n|---|---:|---:|---:|---:|---:|---:|`,
    );
    const a = reliability(test(read("M0 production", game)), 0.1);
    const b = reliability(test(read(chosen, game)), 0.1);
    for (let i = 0; i < 5; i++) {
      const x = a.find((r) => Math.abs(r.from - (0.5 + i * 0.1)) < 1e-9);
      const y = b.find((r) => Math.abs(r.from - (0.5 + i * 0.1)) < 1e-9);
      line([
        `${pct(0.5 + i * 0.1)}–${pct(0.6 + i * 0.1)}`,
        x?.n ?? 0,
        x ? pct(x.said) : "–",
        x ? pct(x.won) : "–",
        y?.n ?? 0,
        y ? pct(y.said) : "–",
        y ? pct(y.won) : "–",
      ]);
    }
    out[`reliability|${game}`] = { m0: a, chosen: b };
  }

  console.log(`\n### By tier and length (test window)\n`);
  console.log(
    "| Game | Cut | n | Log-loss | Δ vs M0 [95% CI] | Accuracy |\n|---|---|---:|---:|---:|---:|",
  );
  const cuts: [string, (r: Row) => boolean][] = [
    ["tiers S and A", (r) => r.tier === "s" || r.tier === "a"],
    ["tiers B to D", (r) => r.tier !== "s" && r.tier !== "a"],
    ["best of 1", (r) => r.bestOf === 1],
    ["best of 3", (r) => r.bestOf === 3],
    ["best of 5 or more", (r) => r.bestOf >= 5],
    ["a side new (< 5 series)", (r) => Math.min(r.seenA, r.seenB) < 5],
  ];
  for (const game of GAMES) {
    const base = test(read("M0 production", game));
    const rows = test(read(chosen, game));
    for (const [label, keep] of cuts) {
      const idx = rows.map((r, i) => (keep(r) ? i : -1)).filter((i) => i >= 0);
      if (idx.length < 30) continue;
      const s = summarize(idx.map((i) => rows[i]!));
      const d = pairedDiff(
        idx.map((i) => base[i]!),
        idx.map((i) => rows[i]!),
      );
      line([
        game,
        label,
        s.n,
        fmt(s.logLoss),
        `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]`,
        pct(s.accuracy),
      ]);
    }
  }

  console.log(
    "\n### Platt scaling fitted on the tuning window, applied to the test window (§4.8)\n",
  );
  console.log("| Game | Stretch | Log-loss before | after |\n|---|---:|---:|---:|");
  for (const game of GAMES) {
    const all = read(chosen, game);
    const a = stretchOf(tune(all));
    line([
      game,
      a.toFixed(3),
      fmt(summarize(test(all)).logLoss),
      fmt(summarize(stretch(test(all), a)).logLoss),
    ]);
  }

  console.log("\n### Form: does a team's recent surprise add to its strength? (from BURN)\n");
  console.log(
    "| Game | Model | Weight of the forecast's log-odds | Weight of form (5 series) [95% CI] |\n|---|---|---:|---:|",
  );
  for (const game of GAMES)
    for (const name of ["M0 production", chosen]) {
      const f = formTest(read(name, game));
      line([
        game,
        name,
        f.a.toFixed(3),
        `${f.b.toFixed(3)} [${f.lo.toFixed(3)}, ${f.hi.toFixed(3)}]`,
      ]);
    }
  save("report", out);
}

const [step = "tune", ...rest] = process.argv.slice(2);
if (step === "tune") await stepTune(rest.length ? rest : Object.keys(VARIANTS));
else if (step === "test") await stepTest(rest);
else if (step === "rows") for (const name of rest) stepRows(name);
else if (step === "report") stepReport(rest);
else if (step === "inspect") stepInspect(rest[0]!, rest[1] as Game);
else throw new Error(`Unknown step ${step}`);

export type { Scored };
