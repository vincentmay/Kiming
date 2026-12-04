/**
 * PLAYER-RATINGS.md §5.4: Kiming's team model as the base. The shipped strengths
 * (`packages/domain/src/predict/strength.ts`: a Bradley–Terry smoother of maps, a side being its
 * team's part plus the mean of its players' parts) with round 1's setting (half-life 180 days,
 * RATINGS-V2.md §4.4), walked over the per-map data of this study: a fit over the 730 days before,
 * refitted every `REFIT` days (production refits daily; weekly costs a little accuracy and saves
 * hours), each map forecast from the last fit. The chance per map is cached in
 * `$RATINGS_DATA/players/ship-<game>.json` for `forecast.ts`.
 *
 *   RATINGS_DATA=~/kiming-ratings-data node --max-old-space-size=8000 scripts/research/ratings/players/ship.ts dota2|lol
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Strengths } from "../../../../packages/domain/src/predict/strength.ts";
import { DATA, DAY, type PGame, TEST_TO, TUNE_FROM, loadGame } from "./load.ts";

const REFIT = Number(process.env.REFIT ?? 7);
const REACH = 730;

export function shipFile(game: PGame) {
  return join(DATA, `ship-${game}.json`);
}

if (import.meta.main) {
  const game = process.argv[2] as PGame;
  const maps = loadGame(game).filter((m) => m.day >= TUNE_FROM - REACH - 10 && m.day < TEST_TO);
  const model = new Strengths({ halfLife: 180 });
  const out: Record<string, number> = {};
  let fitted = -Infinity;
  let i = 0;
  const t0 = Date.now();
  const lineup = (m: (typeof maps)[number], s: 0 | 1) =>
    m.lines
      .filter((l) => l.side === s)
      .map((l) => l.player)
      .sort();
  while (i < maps.length) {
    const day = maps[i]!.day;
    let j = i;
    while (j < maps.length && maps[j]!.day === day) j++;
    if (day >= TUNE_FROM) {
      if (day - fitted >= REFIT) {
        const m = model as unknown as { recs: { at: number }[] };
        m.recs = m.recs.filter((x) => x.at >= (day - REACH) * DAY);
        model.fit(day * DAY);
        fitted = day;
        if (Math.floor(day / 7) % 13 === 0)
          console.error(
            new Date(day * DAY).toISOString().slice(0, 10),
            `${((Date.now() - t0) / 1000).toFixed(0)} s`,
          );
      }
      for (let k = i; k < j; k++) {
        const m = maps[k]!;
        const f = model.forecast(m.teams[0], m.teams[1], {
          bestOf: 1,
          now: day * DAY,
          lineups: [lineup(m, 0), lineup(m, 1)],
        });
        out[m.id] = f.draw ? f.win / (f.win + f.loss) : f.win;
      }
    }
    for (let k = i; k < j; k++) {
      const m = maps[k]!;
      model.add({
        at: m.at,
        teams: m.teams,
        score: m.winner === 0 ? [1, 0] : [0, 1],
        winner: m.winner,
        lineups: [lineup(m, 0), lineup(m, 1)],
      });
    }
    i = j;
  }
  writeFileSync(shipFile(game), JSON.stringify(out));
  console.error(
    `${game}: ${Object.keys(out).length} maps in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
  );
}
