import type { Match, Team } from "@bearing/domain";
import { Dots } from "~/parts/score/dots";
import type { Dot } from "~/view/dots";
import type { SideView } from "~/view/side";

/** Maps on record from which the split by map is worth reading. */
const MAPS_ENOUGH = 15;

/** How the team has done on each map, game by game. */
export function Maps({ all, team, side }: { all: Match[]; team: Team; side: SideView }) {
  const maps = new Map<string, Dot[]>();
  for (const m of all) {
    const index = m.sides.findIndex((s) => s.competitorId === team.id);
    for (const g of m.games) {
      if (g.status !== "finished" || typeof g.winner !== "number") continue;
      // "Map 2" is a position in a series, not a map: where the name is not known, say nothing.
      if (/^Map \d+$/.test(g.label)) continue;
      const list = maps.get(g.label) ?? [];
      list.push(g.winner === index ? { k: "won", side: 0, label: "Won" } : { k: "open" });
      maps.set(g.label, list);
    }
  }
  const rows = [...maps.entries()].sort((a, b) => b[1].length - a[1].length);
  const played = rows.reduce((n, [, dots]) => n + dots.length, 0);
  // A handful of maps says nothing about any one of them.
  if (played < MAPS_ENOUGH) return null;
  return (
    <>
      <h2 className="bx-h2">
        By map <small>Last {played} maps, the latest on the right</small>
      </h2>
      <div className="bx-panel">
        {rows.map(([map, dots]) => {
          const won = dots.filter((d) => d.k === "won").length;
          return (
            <div key={map} className="bx-pp-bm">
              <b>{map}</b>
              <Dots dots={dots} sides={[side]} size={11} fix />
              <span>
                {won}–{dots.length - won}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}
