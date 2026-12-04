/**
 * RATINGS-V2.md round 2, §5.6: how long do top teams go without a series, per game, and when is a
 * team that has gone quiet likely gone? Top team-years: 15+ series at tier S or A in a calendar
 * year (2019–2025). For their idle spells (days between consecutive series):
 *  - the longest spell within each top team-year (the off-season, typically);
 *  - P(plays again within 180 days | idle d days) for d = 30, 60, 90, 120, 180 days.
 *
 *   node scripts/research/ratings/v2/activity.ts
 */
import { ALL_GAMES, DAY, GAME_NAME, ofGame } from "./common.ts";

const q = (a: number[], f: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(f * (s.length - 1))]! : Number.NaN;
};

if (import.meta.main) {
  const END = Math.floor(Date.parse("2026-12-01T00:00:00Z") / DAY);
  console.log(
    "| Game | Top team-years | Longest gap in the year: median / 75th / 90th pct (days) | P(back within 180 d \\| idle 30 / 60 / 90 / 120 / 180 d) | Gaps > 90 d among top teams that came back |",
  );
  console.log("|---|--:|---|---|--:|");
  for (const g of ALL_GAMES) {
    const days = new Map<string, number[]>();
    const top = new Map<string, number>(); // team|year → S/A series
    for (const r of ofGame(g)) {
      for (const t of [r.a, r.b]) {
        const l = days.get(t) ?? [];
        if (l[l.length - 1] !== r.day) l.push(r.day);
        days.set(t, l);
        if (r.tier === "s" || r.tier === "a") {
          const y = new Date(r.day * DAY).getUTCFullYear();
          top.set(`${t}|${y}`, (top.get(`${t}|${y}`) ?? 0) + 1);
        }
      }
    }
    const longest: number[] = [];
    const tops = new Set<string>();
    let n = 0;
    for (const [k, c] of top) {
      const [t, ys] = k.split("|");
      const y = Number(ys);
      if (c < 15 || y < 2019 || y > 2025) continue;
      n++;
      tops.add(t!);
      const a = Math.floor(Date.UTC(y, 0, 1) / DAY);
      const b = Math.floor(Date.UTC(y + 1, 0, 1) / DAY);
      const l = days.get(t!)!.filter((d) => d >= a && d < b);
      let m = 0;
      for (let i = 1; i < l.length; i++) m = Math.max(m, l[i]! - l[i - 1]!);
      longest.push(m);
    }
    // Return probabilities for top teams' idle spells (spell start before END − 180 − d).
    const ds = [30, 60, 90, 120, 180];
    const cnt = ds.map(() => [0, 0]);
    let long = 0;
    let gaps = 0;
    for (const t of tops) {
      const l = days.get(t)!;
      for (let i = 0; i < l.length; i++) {
        const next = l[i + 1];
        const gap = next === undefined ? Infinity : next - l[i]!;
        if (next !== undefined) {
          gaps++;
          if (gap > 90) long++;
        }
        ds.forEach((d, j) => {
          if (l[i]! + d + 180 > END) return;
          if (gap < d) return;
          cnt[j]![0]!++;
          if (gap <= d + 180) cnt[j]![1]!++;
        });
      }
    }
    console.log(
      `| ${GAME_NAME[g]} | ${n} | ${q(longest, 0.5)} / ${q(longest, 0.75)} / ${q(longest, 0.9)} | ${cnt.map(([a, b]) => (a ? `${Math.round((100 * b!) / a!)}%` : "–")).join(" / ")} (n ${cnt.map(([a]) => a).join("/")}) | ${((100 * long) / gaps).toFixed(1)}% |`,
    );
  }
}
