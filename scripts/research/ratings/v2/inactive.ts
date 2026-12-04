/**
 * RATINGS-V2.md §5: inactivity and roster change.
 *
 *   node scripts/research/ratings/v2/inactive.ts cuts <spec> [<spec> …]   # returning / changed sides
 *   node scripts/research/ratings/v2/inactive.ts remedy <spec>             # a time-away term, tuned then tested
 *   node scripts/research/ratings/v2/inactive.ts audit                      # stale teams in past tables
 *
 * A side "returns" when its last series was at least T days before; its line-up "changed" when
 * at least three of its players were not in the line-up of its previous series. Bias is the
 * side's mean (result − chance): below 0 the model rated it too high.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, type Game } from "../data.ts";
import { pairedDiff, rng, summarize, type Scored } from "../metrics.ts";
import type { Row } from "../models.ts";
import { ALL_GAMES, GAME_NAME, ci, lineupAt, ofGame } from "./common.ts";
import { rowsFor, testRows, tuneRows } from "./core.ts";
import type { Month } from "./monthly.ts";

interface Ctx {
  idleA: number;
  idleB: number;
  changedA: number;
  changedB: number;
}

/** For every series, how long each side had been away and how much its line-up changed. */
export function contextOf(game: Game): Map<string, Ctx> {
  const last = new Map<string, { day: number; who?: string[] }>();
  const out = new Map<string, Ctx>();
  for (const r of ofGame(game)) {
    const ctx: Ctx = { idleA: 0, idleB: 0, changedA: 0, changedB: 0 };
    for (const [t, k] of [
      [r.a, "A"],
      [r.b, "B"],
    ] as const) {
      const prev = last.get(t);
      const who = lineupAt(t, r.day);
      ctx[`idle${k}`] = prev ? r.day - prev.day : -1;
      if (prev?.who && who) ctx[`changed${k}`] = who.filter((p) => !prev.who!.includes(p)).length;
      last.set(t, { day: r.day, who: who ?? prev?.who });
    }
    out.set(r.key, ctx);
  }
  return out;
}

/** The side's view of a row: chance and result from side `s`'s point of view. */
const side = (r: Row, s: "A" | "B") =>
  s === "A" ? { p: r.p, y: r.y } : { p: 1 - r.p, y: 1 - r.y };

function bootMean(xs: { v: number; week: number }[], seed = 9) {
  const weeks = new Map<number, { s: number; n: number }>();
  for (const x of xs) {
    const w = weeks.get(x.week) ?? { s: 0, n: 0 };
    w.s += x.v;
    w.n++;
    weeks.set(x.week, w);
  }
  const blocks = [...weeks.values()];
  const rnd = rng(seed);
  const ms: number[] = [];
  for (let k = 0; k < 1000; k++) {
    let s = 0;
    let n = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[Math.floor(rnd() * blocks.length)]!;
      s += b.s;
      n += b.n;
    }
    ms.push(n ? s / n : 0);
  }
  ms.sort((a, b) => a - b);
  const mean = xs.reduce((s, x) => s + x.v, 0) / Math.max(1, xs.length);
  return { mean, lo: ms[25]!, hi: ms[975]! };
}

const pp = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(100 * x).toFixed(1)}`;

function cuts(specs: string[]) {
  console.log(
    "\nBias = mean (won − chance) of the side in the cut, in percentage points, tuning and test windows together (2022-01 to 2026-11); 95% CI by weeks. Below 0: rated too high.\n",
  );
  console.log(`| Game | Cut | n | ${specs.map((s) => `${s} bias [CI] · log-loss`).join(" | ")} |`);
  console.log(`|---|---|--:|${specs.map(() => "---").join("|")}|`);
  for (const g of ALL_GAMES) {
    const ctx = contextOf(g);
    const rowsBy = specs.map((s) => [...tuneRows(rowsFor(g, s)), ...testRows(rowsFor(g, s))]);
    const cutsDef: [string, (c: Ctx, s: "A" | "B") => boolean][] = [
      ["back after 30–89 days", (c, s) => c[`idle${s}`] >= 30 && c[`idle${s}`] < 90],
      ["back after 90–179 days", (c, s) => c[`idle${s}`] >= 90 && c[`idle${s}`] < 180],
      ["back after 180+ days", (c, s) => c[`idle${s}`] >= 180],
      ["3+ new players", (c, s) => c[`changed${s}`] >= 3],
      [
        "no break, ≤1 new player",
        (c, s) => c[`idle${s}`] >= 0 && c[`idle${s}`] < 30 && c[`changed${s}`] <= 1,
      ],
    ];
    for (const [label, test] of cutsDef) {
      const cells: string[] = [];
      let n = 0;
      for (const rows of rowsBy) {
        const xs: { v: number; week: number }[] = [];
        const sc: Scored[] = [];
        for (const r of rows) {
          const c = ctx.get(r.key)!;
          for (const s of ["A", "B"] as const) {
            if (!test(c, s)) continue;
            const v = side(r, s);
            xs.push({ v: v.y - v.p, week: r.week });
            sc.push({ p: v.p, y: v.y, week: r.week });
          }
        }
        n = xs.length;
        const b = bootMean(xs);
        cells.push(
          `${pp(b.mean)} [${pp(b.lo)}, ${pp(b.hi)}] · ${summarize(sc).logLoss.toFixed(3)}`,
        );
      }
      console.log(`| ${GAME_NAME[g]} | ${label} | ${n} | ${cells.join(" | ")} |`);
    }
  }
}

/**
 * A time-away term on top of a model's chance: each side loses δ log-odds per year away
 * (capped at two years), the long-standing advice of FiveThirtyEight's "regress to the mean"
 * and Glicko's growing deviation, in its simplest form. δ is chosen on the tuning window.
 */
function remedy(spec: string) {
  console.log(
    `\n| Game | δ chosen (log-odds per year away) | Test Δ log-loss on series with a side back after 90+ days [95% CI] [n] |`,
  );
  console.log("|---|--:|---|");
  for (const g of ALL_GAMES) {
    const ctx = contextOf(g);
    const adj = (rows: Row[], d: number) =>
      rows.map((r) => {
        const c = ctx.get(r.key)!;
        const f = (x: number) => (x > 0 ? Math.min(x, 730) / 365 : 0);
        const p = Math.min(1 - 1e-9, Math.max(1e-9, r.p));
        const z = Math.log(p / (1 - p)) - d * f(c.idleA) + d * f(c.idleB);
        return { ...r, p: 1 / (1 + Math.exp(-z)) };
      });
    const all = rowsFor(g, spec);
    const tune = tuneRows(all);
    let best = 0;
    let bestL = Infinity;
    for (const d of [-0.4, -0.2, -0.1, 0, 0.1, 0.2, 0.4, 0.8]) {
      const l = summarize(adj(tune, d) as Scored[]).logLoss;
      if (l < bestL) [best, bestL] = [d, l];
    }
    const test = testRows(all).filter((r) => {
      const c = ctx.get(r.key)!;
      return c.idleA >= 90 || c.idleB >= 90;
    });
    const before = summarize(test as Scored[]).logLoss;
    const after = summarize(adj(test, best) as Scored[]).logLoss;
    const d = ci(pairedDiff(test as Scored[], adj(test, best) as Scored[]));
    console.log(`| ${GAME_NAME[g]} | ${best} | ${d} [n ${test.length}] |`);
    void after;
    void before;
  }
}

/**
 * Past tables: how often a placed top-10 team (as of a month's end, with the shipped gate:
 * deviation < 75, played within 180 days) never played again, or had lost most of its last
 * line-up to other teams by then.
 */
function audit() {
  const f = join(DATA, "v2-monthly.json");
  if (!existsSync(f)) throw new Error("run monthly.ts first");
  const months = JSON.parse(readFileSync(f, "utf8")) as Month[];
  console.log(
    "\n| Game | Month-ends | Top-10 places | …idle 90–180 days | …never played again | …most of last line-up playing elsewhere | #1 idle 90+ days |",
  );
  console.log("|---|--:|--:|--:|--:|--:|--:|");
  for (const g of ALL_GAMES) {
    const rs = ofGame(g);
    const nextPlay = new Map<string, number[]>();
    for (const r of rs)
      for (const t of [r.a, r.b]) nextPlay.set(t, [...(nextPlay.get(t) ?? []), r.day]);
    // Each player's teams by day, from the line-ups of the series.
    const playerAt = new Map<string, { day: number; team: string }[]>();
    for (const r of rs)
      for (const t of [r.a, r.b])
        for (const p of lineupAt(t, r.day) ?? [])
          playerAt.set(p, [...(playerAt.get(p) ?? []), { day: r.day, team: t }]);
    let monthsN = 0;
    let places = 0;
    let idle = 0;
    let never = 0;
    let moved = 0;
    let topIdle = 0;
    const lastDay = rs[rs.length - 1]!.day;
    const examples: string[] = [];
    // Only month-ends with 180 days of results after them, so "never again" can be told.
    for (const m of months.filter(
      (x) => x.game === g && x.day >= Date.parse("2020-01-01") / 864e5 && x.day <= lastDay - 180,
    )) {
      const placed = m.rows
        .filter((r) => r.deviation < 75 && m.day - r.lastPlayed <= 180)
        .slice(0, 10);
      if (placed.length < 10) continue;
      monthsN++;
      placed.forEach((r, i) => {
        places++;
        const away = m.day - r.lastPlayed;
        if (away >= 90) {
          idle++;
          if (i === 0) topIdle++;
        }
        if (!(nextPlay.get(r.team) ?? []).some((d) => d >= m.day)) {
          never++;
          if (i < 3)
            examples.push(
              `${m.iso} #${i + 1} ${r.name} (last played ${new Date(r.lastPlayed * 864e5).toISOString().slice(0, 10)})`,
            );
        }
        const who = lineupAt(r.team, r.lastPlayed) ?? [];
        const gone = who.filter((p) =>
          (playerAt.get(p) ?? []).some(
            (x) => x.team !== r.team && x.day > r.lastPlayed && x.day < m.day,
          ),
        );
        if (who.length && gone.length >= Math.ceil(who.length / 2)) moved++;
      });
    }
    const pc = (x: number) => `${x} (${((100 * x) / Math.max(1, places)).toFixed(1)}%)`;
    console.log(
      `| ${GAME_NAME[g]} | ${monthsN} | ${places} | ${pc(idle)} | ${pc(never)} | ${pc(moved)} | ${topIdle} |`,
    );
    if (examples.length) console.error(`${GAME_NAME[g]}: ${examples.slice(0, 6).join("; ")}`);
  }
}

if (import.meta.main) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "cuts") cuts(args);
  else if (cmd === "remedy") remedy(args[0] ?? "ship");
  else if (cmd === "audit") audit();
  else console.error("usage: inactive.ts cuts|remedy|audit");
}
