/**
 * RATINGS-V2.md round 2, §4.10 point 4: the parallel player study's online player rating
 * (PLAYER-RATINGS.md §5.1, `pelo`) on production's data. An Elo per player from results only: a
 * side is the mean of its line-up's ratings (the event line-up Kiming holds, `lineupAt`), and
 * after every map each of its players moves by K·(result − forecast). A side with no known
 * line-up is rated by its team id instead (an Elo of its own, same K). Maps are taken in
 * alternating order within a series, as the filters do. Options: k (K per map, Elo points).
 *
 *   spec: pelo:k=16
 */
import { seriesOutcome } from "../../../../packages/domain/src/predict/series.ts";
import type { Model } from "../models.ts";
import { type Res2, lineupAt } from "./common.ts";

export function playerElo(o: { name: string; k: number }): Model {
  const rating = new Map<string, number>();
  const ids = (team: string, day: number) => {
    const who = lineupAt(team, day);
    return who?.length ? who : [`team:${team}`];
  };
  const mean = (xs: string[]) => xs.reduce((s, x) => s + (rating.get(x) ?? 1500), 0) / xs.length;
  const pOf = (d: number) => 1 / (1 + 10 ** (-d / 400));
  return {
    name: o.name,
    predict(r) {
      const d = mean(ids(r.a, r.day)) - mean(ids(r.b, r.day));
      const out = seriesOutcome(pOf(d), r.bestOf);
      return {
        p: out.draw ? out.win / (out.win + out.loss) : out.win,
        firm: true,
        d: (d * Math.LN10) / 400,
      };
    },
    add(day) {
      for (const r of day as Res2[]) {
        let [x, y] = r.score;
        if (x + y === 0) {
          if (r.winner === 0) x = 1;
          else if (r.winner === 1) y = 1;
          else continue;
        }
        const A = ids(r.a, r.day);
        const B = ids(r.b, r.day);
        while (x + y > 0) {
          const seq: (0 | 1)[] = [];
          if (x > 0 && (x >= y || y === 0)) {
            seq.push(0);
            x--;
          }
          if (y > 0) {
            seq.push(1);
            y--;
          }
          for (const w of seq) {
            const e = pOf(mean(A) - mean(B));
            const move = o.k * ((w === 0 ? 1 : 0) - e);
            for (const p of A) rating.set(p, (rating.get(p) ?? 1500) + move);
            for (const p of B) rating.set(p, (rating.get(p) ?? 1500) - move);
          }
        }
      }
    },
  };
}
