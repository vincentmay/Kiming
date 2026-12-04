/**
 * RATINGS-V2.md round 2, §8.5–8.6: an overall chess rating across time controls, and activity
 * per time control.
 *
 *   node scripts/research/ratings/v2/chess-r2.ts overall     # weights tuned on 2024, test 2025–26
 *   node scripts/research/ratings/v2/chess-r2.ts activity    # gaps per time control, top players
 *
 * Data and protocol as chess-v2.ts (§8.2): Lichess broadcast games between two FIDE-identified
 * players; each player's FIDE rating per time control as the PGNs carry it, made "live" (every
 * result since that list, K = 45, halved from 2400) and, for rapid and blitz, blended half with
 * the classical one (round 1's best model, "specific" here). The overall rating is one number per
 * player: a weighted mean of the player's three live ratings, a_s·S + a_r·R + a_b·B over the
 * lists the player has, the weights chosen on 2024. Each model gets its own Davidson model per
 * time control (six numbers each), fitted on 2024.
 */
import { loadBroadcast, type ChessGame } from "./chess-load.ts";
import { type Row, meanLoss, minimize, pairedEvents } from "./chess-v2.ts";

const DAY0 = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);
const TUNE = [DAY0("2024-01-01"), DAY0("2025-01-01")] as const;
const TEST = [DAY0("2025-01-01"), DAY0("2026-12-01")] as const;
const SP = ["s", "r", "b"] as const;
type Sp = (typeof SP)[number];
const K = 45;
const E = (d: number) => 1 / (1 + 10 ** (-d / 400));

/** Every game's both players' live ratings in all three lists (NaN where none), before the round. */
function liveAll(games: ChessGame[]) {
  const N = games.length;
  const out = new Float64Array(N * 6).fill(Number.NaN);
  const base = new Map<string, number>(); // p|sp → last PGN rating
  const delta = new Map<string, { base: number; d: number }>();
  const cur = (p: string, sp: Sp) => {
    const b = base.get(`${p}|${sp}`);
    if (b === undefined) return Number.NaN;
    const l = delta.get(`${p}|${sp}`);
    return b + (l && l.base === b ? l.d : 0);
  };
  let i = 0;
  while (i < N) {
    let j = i;
    while (j < N && games[j]!.day === games[i]!.day && games[j]!.round === games[i]!.round) j++;
    for (let k = i; k < j; k++) {
      const g = games[k]!;
      // The game's own PGN rating is the list's current value for this player.
      if (g.we !== undefined) base.set(`${g.w}|${g.speed}`, g.we);
      if (g.be !== undefined) base.set(`${g.b}|${g.speed}`, g.be);
    }
    for (let k = i; k < j; k++) {
      const g = games[k]!;
      SP.forEach((sp, m) => {
        out[k * 6 + m] = cur(g.w, sp);
        out[k * 6 + 3 + m] = cur(g.b, sp);
      });
    }
    for (let k = i; k < j; k++) {
      const g = games[k]!;
      if (g.we === undefined || g.be === undefined) continue;
      const kw = `${g.w}|${g.speed}`;
      const kb = `${g.b}|${g.speed}`;
      let lw = delta.get(kw);
      let lb = delta.get(kb);
      if (!lw || lw.base !== g.we) lw = { base: g.we, d: 0 };
      if (!lb || lb.base !== g.be) lb = { base: g.be, d: 0 };
      const e = E(g.we + lw.d - (g.be + lb.d));
      lw.d += K * (g.we >= 2400 ? 0.5 : 1) * (g.s - e);
      lb.d -= K * (g.be >= 2400 ? 0.5 : 1) * (g.s - e);
      delta.set(kw, lw);
      delta.set(kb, lb);
    }
    i = j;
  }
  return out;
}

/** "Specific" (round 1's blend+live): own list live, rapid/blitz half with classical. */
const specific = (v: Float64Array, k: number, side: 0 | 3, sp: Sp) => {
  const s = v[k * 6 + side]!;
  const own = v[k * 6 + side + SP.indexOf(sp)]!;
  if (sp === "s") return s;
  if (Number.isNaN(own)) return s;
  return Number.isNaN(s) ? own : 0.5 * own + 0.5 * s;
};
const overall = (v: Float64Array, k: number, side: 0 | 3, a: readonly number[]) => {
  let num = 0;
  let den = 0;
  for (let m = 0; m < 3; m++) {
    const x = v[k * 6 + side + m]!;
    if (Number.isNaN(x) || a[m] === 0) continue;
    num += a[m]! * x;
    den += a[m]!;
  }
  return den ? num / den : Number.NaN;
};

function rowsWith(
  games: ChessGame[],
  idx: number[],
  rate: (k: number, side: 0 | 3) => number,
): Row[] {
  const out: Row[] = [];
  for (const k of idx) {
    const g = games[k]!;
    const rw = rate(k, 0);
    const rb = rate(k, 3);
    if (Number.isNaN(rw) || Number.isNaN(rb)) continue;
    out.push({
      i: k,
      d: rw - rb,
      L: (rw + rb) / 2,
      speed: g.speed,
      s: g.s,
      ev: g.event,
      day: g.day,
    });
  }
  return out;
}
const T0 = [35, 400, Math.log(0.3), 0.15, 0, 0];
const STEP = [20, 60, 0.3, 0.05, 0.01, 0.01];
/** Davidson numbers per time control, fitted on the tuning rows of that time control. */
const fitPer = (rows: Row[]) =>
  Object.fromEntries(
    SP.map((sp) => {
      const part = rows.filter((r) => r.speed === sp);
      // Only the first four numbers matter within one time control.
      const t = minimize(
        (x) => meanLoss(part, [...x, 0, 0]),
        T0.slice(0, 4),
        STEP.slice(0, 4),
        250,
      );
      return [sp, [...t, 0, 0]];
    }),
  );
const lossPer = (rows: Row[], th: Record<string, number[]>) =>
  rows.reduce((s, r) => s + meanLoss([r], th[r.speed]!), 0) / rows.length;
const sg = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(4);

function overallRun() {
  const games = loadBroadcast();
  const v = liveAll(games);
  const inW = (w: readonly [number, number]) =>
    games.map((_, k) => k).filter((k) => games[k]!.day >= w[0] && games[k]!.day < w[1]);
  const tune = inW(TUNE);
  const test = inW(TEST);
  // Common sample: games where every model has both players (the specific model is the strictest).
  const has = (k: number) =>
    !Number.isNaN(specific(v, k, 0, games[k]!.speed)) &&
    !Number.isNaN(specific(v, k, 3, games[k]!.speed));
  const tuneC = tune.filter(has);
  const testC = test.filter(has);
  const spec = (k: number, side: 0 | 3) => specific(v, k, side, games[k]!.speed);
  const specTune = rowsWith(games, tuneC, spec);
  const thSpec = fitPer(specTune);
  const grid: number[][] = [];
  for (const ar of [0, 0.5, 1]) for (const ab of [0, 0.25, 0.5, 1]) grid.push([1, ar, ab]);
  const scored = grid.map((a) => {
    const rows = rowsWith(games, tuneC, (k, s) => overall(v, k, s, a));
    const th = fitPer(rows);
    return {
      a,
      th,
      all: lossPer(rows, th),
      s: lossPer(
        rows.filter((r) => r.speed === "s"),
        th,
      ),
    };
  });
  const bestAll = scored.reduce((x, y) => (y.all < x.all ? y : x));
  const bestS = scored.reduce((x, y) => (y.s < x.s ? y : x));
  console.log(
    `Tuning games (2024): ${tuneC.length}; test games (2025-01 to 2026-11): ${testC.length}.`,
  );
  console.log(
    `Specific per time control (round 1's blend + live): tuning log-loss ${lossPer(specTune, thSpec).toFixed(4)}.`,
  );
  console.log(
    "\nOverall weights a_s / a_r / a_b, tuning log-loss on all games and on classical games:\n",
  );
  console.log("| a_r \\ a_b | " + [0, 0.25, 0.5, 1].join(" | ") + " |");
  console.log("|---|" + [0, 0.25, 0.5, 1].map(() => "--:").join("|") + "|");
  for (const ar of [0, 0.5, 1])
    console.log(
      `| ${ar} | ${[0, 0.25, 0.5, 1]
        .map((ab) => {
          const x = scored.find((q) => q.a[1] === ar && q.a[2] === ab)!;
          return `${x.all.toFixed(4)} / ${x.s.toFixed(4)}`;
        })
        .join(" | ")} |`,
    );
  console.log(
    `\nChosen for all games: ${bestAll.a.join(" / ")}; chosen for classical games: ${bestS.a.join(" / ")}.\n`,
  );
  const header = (k: number, side: 0 | 3) => {
    const g = games[k]!;
    return (side === 0 ? g.we : g.be) ?? Number.NaN;
  };
  const models: [string, (k: number, s: 0 | 3) => number, number[] | undefined][] = [
    ["FIDE list of the game's time control (header)", header, undefined],
    ["specific: own list live, rapid/blitz ½ classical (round 1)", spec, undefined],
    [
      `overall, weights for all games (${bestAll.a.join("/")})`,
      (k, s) => overall(v, k, s, bestAll.a),
      undefined,
    ],
    [
      `overall, weights for classical (${bestS.a.join("/")})`,
      (k, s) => overall(v, k, s, bestS.a),
      undefined,
    ],
    ["overall, equal weights (1/1/1)", (k, s) => overall(v, k, s, [1, 1, 1]), undefined],
    ["classical live only (1/0/0)", (k, s) => overall(v, k, s, [1, 0, 0]), undefined],
  ];
  const testCommon = testC.filter(
    (k) => !Number.isNaN(header(k, 0)) && !Number.isNaN(header(k, 3)),
  );
  const specRowsTest = rowsWith(games, testCommon, spec);
  const thS = thSpec;
  console.log(
    `Test: ${testCommon.length} games (both PGN ratings known). Δ against the specific model (below 0 = better than it).\n`,
  );
  console.log(
    "| Rating | 3-way log-loss | Δ vs specific [95% CI] | Classical Δ | Rapid Δ | Blitz Δ |",
  );
  console.log("|---|--:|---|---|---|---|");
  for (const [name, rate] of models) {
    const tuneRows = rowsWith(
      games,
      tuneC.filter((k) => !Number.isNaN(header(k, 0)) && !Number.isNaN(header(k, 3))),
      rate,
    );
    const th = fitPer(tuneRows);
    const rows = rowsWith(games, testCommon, rate);
    if (rows.length !== specRowsTest.length) {
      console.log(`| ${name} | – (${rows.length} rows) |`);
      continue;
    }
    const l = lossPer(rows, th);
    const cell = (sp?: Sp) => {
      const a = specRowsTest.filter((r) => !sp || r.speed === sp);
      const b = rows.filter((r) => !sp || r.speed === sp);
      if (name.startsWith("specific")) return "–";
      // pairedEvents takes one θ per side; score per time control with each one's θ.
      const d = pairedEvents(a, thS[sp ?? "s"]!, b, th[sp ?? "s"]!);
      if (sp) return `${sg(d.mean)} [${sg(d.lo)}, ${sg(d.hi)}]`;
      return `${sg(lossPer(b, th) - lossPer(a, thS))}`;
    };
    console.log(
      `| ${name} | ${l.toFixed(4)} | ${cell()} | ${cell("s")} | ${cell("r")} | ${cell("b")} |`,
    );
  }
  // Who is on top, by the overall rating chosen for all games, at the end of each year.
  for (const end of ["2023-12-31", "2024-12-31", "2025-12-31", "2026-11-30"]) {
    const day = DAY0(end);
    const last = new Map<string, { k: number; side: 0 | 3; day: number }>();
    for (let k = 0; k < games.length && games[k]!.day <= day; k++) {
      last.set(games[k]!.w, { k, side: 0, day: games[k]!.day });
      last.set(games[k]!.b, { k, side: 3, day: games[k]!.day });
    }
    const list = [...last]
      .filter(([, x]) => day - x.day <= 365)
      .map(([p, x]) => ({
        p,
        o: overall(v, x.k, x.side, bestAll.a),
        s: v[x.k * 6 + x.side]!,
        r: v[x.k * 6 + x.side + 1]!,
        b: v[x.k * 6 + x.side + 2]!,
      }))
      .filter((x) => !Number.isNaN(x.o))
      .sort((a, b) => b.o - a.o)
      .slice(0, 10);
    console.log(
      `\nTop 10 by the overall rating, ${end} (FIDE id: overall · classical / rapid / blitz live, before that day's games):\n` +
        list
          .map(
            (x, i) =>
              `${i + 1}. ${x.p}: ${x.o.toFixed(0)} · ${[x.s, x.r, x.b].map((y) => (Number.isNaN(y) ? "–" : y.toFixed(0))).join(" / ")}`,
          )
          .join("\n"),
    );
  }
}

function activity() {
  const games = loadBroadcast();
  const end = DAY0("2026-12-01");
  // Top 100 by the last classical PGN rating seen (2023 on, FIDE ids).
  const lastS = new Map<string, number>();
  const days = new Map<string, number[]>();
  for (const g of games) {
    for (const [p, e] of [
      [g.w, g.we],
      [g.b, g.be],
    ] as const) {
      if (g.speed === "s" && e) lastS.set(p, e);
      const key = `${p}|${g.speed}`;
      const l = days.get(key) ?? [];
      if (l[l.length - 1] !== g.day) l.push(g.day);
      days.set(key, l);
    }
  }
  const top = [...lastS]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 100)
    .map(([p]) => p);
  console.log(
    "| Time control | Top-100 classical players with a broadcast game in it: last 6 / 12 / 24 months | Gaps between game days (median / 90th pct / 95th pct, days) | P(plays again within 12 months | idle 6 months) |",
  );
  console.log("|---|---|---|---|");
  for (const sp of SP) {
    const inLast = (m: number) =>
      top.filter((p) => (days.get(`${p}|${sp}`) ?? []).some((d) => d >= end - m * 30.44)).length;
    const gaps: number[] = [];
    let idle6 = 0;
    let back = 0;
    for (const p of top) {
      const l = days.get(`${p}|${sp}`) ?? [];
      for (let i = 1; i < l.length; i++) gaps.push(l[i]! - l[i - 1]!);
      // Every day d (step 30) with the player idle 180 days, before end − 365: back within 365?
      for (let d = DAY0("2021-01-01"); d < end - 365; d += 30) {
        const prev = l.filter((x) => x <= d).at(-1);
        if (prev === undefined || d - prev < 180 || d - prev >= 210) continue;
        idle6++;
        if (l.some((x) => x > d && x <= d + 365)) back++;
      }
    }
    gaps.sort((a, b) => a - b);
    const q = (f: number) => gaps[Math.floor(f * (gaps.length - 1))] ?? Number.NaN;
    console.log(
      `| ${{ s: "classical", r: "rapid", b: "blitz" }[sp]} | ${inLast(6)} / ${inLast(12)} / ${inLast(24)} | ${q(0.5)} / ${q(0.9)} / ${q(0.95)} | ${idle6 ? `${((100 * back) / idle6).toFixed(0)}% (${idle6})` : "–"} |`,
    );
  }
  const who = process.argv[3] ?? "2016192"; // Hikaru Nakamura's FIDE id
  console.log(
    `\nPlayer ${who}: broadcast game days per year and time control (classical / rapid / blitz):`,
  );
  for (let y = 2020; y <= 2026; y++) {
    const a = DAY0(`${y}-01-01`);
    const b = DAY0(`${y + 1}-01-01`);
    console.log(
      `${y}: ${SP.map((sp) => (days.get(`${who}|${sp}`) ?? []).filter((d) => d >= a && d < b).length).join(" / ")}`,
    );
  }
  const lastDay = (sp: Sp) => (days.get(`${who}|${sp}`) ?? []).at(-1);
  console.log(
    `Last game day: ${SP.map((sp) => {
      const d = lastDay(sp);
      return d === undefined ? "–" : new Date(d * 86400000).toISOString().slice(0, 10);
    }).join(" / ")}`,
  );
}

if (import.meta.main) {
  const cmd = process.argv[2] ?? "overall";
  if (cmd === "overall") overallRun();
  else if (cmd === "activity") activity();
}
