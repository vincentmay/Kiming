/**
 * RATINGS-V2.md round 2, §5.6: when is a team still "the same team"? For every change of a team's
 * line-up (its event line-up differs from the one at its previous series), the next 10 series are
 * labelled by how many of the previous line-up's players stayed (k of n; n = 5, Rocket League 3).
 * For each k: the side's bias (won − forecast chance) under the model with players' parts and
 * under the same model without them (the team's own part only), 2022-01 to 2026-11.
 *
 *   node scripts/research/ratings/v2/rosters.ts [withPlayers] [teamOnly]
 */
import type { Game } from "../data.ts";
import { ALL_GAMES, GAME_NAME, lineupAt } from "./common.ts";
import { rowsFor } from "./core.ts";
import { specFor } from "./round2.ts";

const SIZE: Record<Game, number> = {
  cs2: 5,
  lol: 5,
  dota2: 5,
  valorant: 5,
  r6siege: 5,
  "rocket-league": 3,
} as Record<Game, number>;

function run(withP: string, teamOnly: string) {
  console.log(
    "| Game | Players kept of the last line-up | Series (next 10 after the change) | Bias with players' parts (pts) [95% CI] | Bias, team part only (pts) [95% CI] | Log-loss with / without players | Cost of leaving players out |",
  );
  console.log("|---|---|--:|---|---|---|--:|");
  for (const g of ALL_GAMES) {
    const n = SIZE[g];
    const A = rowsFor(g, specFor(withP, g));
    const B = rowsFor(g, specFor(teamOnly, g));
    const prev = new Map<string, string[]>();
    const since = new Map<string, { k: number; left: number }>();
    const acc = new Map<string, { e1: number[]; e2: number[]; l1: number; l2: number }>();
    for (let i = 0; i < A.length; i++) {
      const r = A[i]!;
      const q = B[i]!;
      for (const [team, side] of [
        [r.a, 0],
        [r.b, 1],
      ] as const) {
        const lu = lineupAt(team, r.day);
        if (!lu || lu.length < n) continue;
        const was = prev.get(team);
        if (was && was.join() !== lu.join()) {
          const kept = Math.min(n, lu.filter((p) => was.includes(p)).length);
          if (kept < n) since.set(team, { k: kept, left: 10 });
        }
        prev.set(team, lu);
        const s = since.get(team);
        const key = s && s.left > 0 ? `${Math.max(s.k, n - 3)}` : "none";
        if (s && s.left > 0) s.left--;
        const pA = side === 0 ? r.p : 1 - r.p;
        const pB = side === 0 ? q.p : 1 - q.p;
        const y = side === 0 ? r.y : 1 - r.y;
        const x = acc.get(key) ?? { e1: [], e2: [], l1: 0, l2: 0 };
        x.e1.push(y - pA);
        x.e2.push(y - pB);
        x.l1 += -Math.log(Math.max(1e-9, y ? pA : 1 - pA));
        x.l2 += -Math.log(Math.max(1e-9, y ? pB : 1 - pB));
        acc.set(key, x);
      }
    }
    const ci = (e: number[]) => {
      const m = e.reduce((s, v) => s + v, 0) / e.length;
      const sd = Math.sqrt(
        e.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, e.length - 1) / e.length,
      );
      const f = (v: number) => (v >= 0 ? "+" : "−") + Math.abs(100 * v).toFixed(1);
      return `${f(m)} [${f(m - 1.96 * sd)}, ${f(m + 1.96 * sd)}]`;
    };
    const keys = ["none", ...Array.from({ length: 3 }, (_, i) => `${n - 1 - i}`)].filter((k) =>
      acc.has(k),
    );
    for (const k of keys) {
      const x = acc.get(k)!;
      const label =
        k === "none"
          ? "no change in the last 10 series"
          : Number(k) === n - 3 && n > 3
            ? `${k} or fewer of ${n}`
            : `${k} of ${n}`;
      console.log(
        `| ${GAME_NAME[g]} | ${label} | ${x.e1.length} | ${ci(x.e1)} | ${ci(x.e2)} | ${(x.l1 / x.e1.length).toFixed(3)} / ${(x.l2 / x.e2.length).toFixed(3)} | +${((x.l2 - x.l1) / x.e1.length).toFixed(3)} |`,
      );
    }
  }
}

if (import.meta.main) run(process.argv[2] ?? "bt:h=180", process.argv[3] ?? "bt:h=180,p=0");
