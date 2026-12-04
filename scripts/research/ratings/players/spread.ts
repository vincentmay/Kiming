/**
 * PLAYER-RATINGS.md §7.2 and §8.1 phase 3: how far a player's percentile moves from one 12 months
 * to the next, per measure of the app's "How they played" block (`packages/domain/src/
 * performance.ts`), on the study's data. The app's band is the percentile plus and minus the
 * median absolute change printed here (`SPREAD`).
 *
 * Players with 30+ maps in the same role and level in two consecutive windows (calendar years
 * 2021–2025, then the 12 months to 2026-12-01), measured exactly as the app measures them.
 *
 *   RATINGS_DATA=~/kiming-ratings-data node --max-old-space-size=8000 scripts/research/ratings/players/spread.ts dota2|lol
 */

import {
  type MeasureKey,
  type PerfGame,
  type PerfLine,
  type PerfMap,
  measuresOf,
  performanceOf,
} from "../../../../packages/domain/src/performance.ts";
import { type PGame, type PMap, loadGame } from "./load.ts";

const game = (process.argv[2] ?? "lol") as PGame;

function toPerf(m: PMap): PerfMap {
  const lines: PerfLine[] = m.lines.map((l) => {
    const out: PerfLine = {
      who: l.player,
      side: l.side,
      role: l.role,
      k: l.s.k!,
      d: l.s.d!,
      a: l.s.a!,
      gold: l.s.nw!,
      cs: l.s.cspm! * m.minutes,
      dmg: l.s.dmgpm! * m.minutes,
    };
    if (Number.isFinite(l.s.g10) && Number.isFinite(l.s.x10) && Number.isFinite(l.s.lh10)) {
      out.g10 = l.s.g10!;
      out.x10 = l.s.x10!;
      out.lh10 = l.s.lh10!;
    }
    return out;
  });
  return {
    key: m.id,
    game: m.game as PerfGame,
    at: m.at,
    // As the app: League's study data are all of the top level; Dota 2 has one level.
    level: 1,
    minutes: m.minutes,
    lines,
  };
}

const maps = loadGame(game).map(toPerf);
console.log(`${game}: ${maps.length} maps`);

const ends = [2022, 2023, 2024, 2025, 2026].map((y) => Date.UTC(y, 0, 1));
ends.push(Date.UTC(2026, 11, 1));
const windows = ends.map((end) => new Map(performanceOf(maps, game, end).map((p) => [p.who, p])));

const changes = new Map<MeasureKey, number[]>();
let pairs = 0;
for (let i = 0; i + 1 < windows.length; i++) {
  for (const [who, a] of windows[i]!) {
    const b = windows[i + 1]!.get(who);
    if (!b || a.role !== b.role || a.level !== b.level) continue;
    if (!a.measures.length || !b.measures.length) continue;
    pairs++;
    for (const ma of a.measures) {
      const mb = b.measures.find((x) => x.key === ma.key);
      if (!mb) continue;
      const list = changes.get(ma.key) ?? [];
      list.push(Math.abs(ma.pct - mb.pct));
      changes.set(ma.key, list);
    }
  }
}

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? Number.NaN;
};
console.log(`player pairs (same role and level, both windows with 30+ maps): ${pairs}`);
console.log("measure       n    median |Δ|   80% |Δ|");
for (const m of measuresOf(game)) {
  const list = changes.get(m.key) ?? [];
  console.log(
    `${m.key.padEnd(12)} ${String(list.length).padStart(5)} ${String(quantile(list, 0.5)).padStart(10)} ${String(quantile(list, 0.8)).padStart(9)}`,
  );
}
