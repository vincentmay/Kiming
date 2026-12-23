import { useChampionPool } from "~/data/pool";
import { Champ } from "~/parts/marks/champion";
import type { Board } from "~/view/board";
import { withheldOf } from "~/viewer/hidden-scores";

/**
 * The champions a League player has played this year, most played first, each with how many
 * games and how many of them were won.
 */
export function Pool({
  handle,
  team,
  teamId,
  board,
}: {
  handle: string;
  team: string;
  teamId: string;
  board: Board;
}) {
  const year = new Date(board.now).getFullYear();
  const pool = useChampionPool(handle, team, year);
  // The wiki counts every game of the year: with a result of the team's kept to watch later,
  // its wins would tell it.
  if (!pool.length || withheldOf(board.atlas).has(teamId)) return null;
  // Where a champion's picture is filed is known from the drafts Bearing already has.
  const filed = new Map<string, { key?: string; patch?: string }>();
  for (const m of board.atlas.world.matches)
    for (const g of m.games)
      for (const c of g.draft?.picks.flat() ?? [])
        if (c.key && !filed.has(c.name)) filed.set(c.name, { key: c.key, patch: g.draft?.patch });
  const anyPatch = [...filed.values()].find((f) => f.patch)?.patch;
  return (
    <>
      <h2 className="bx-h2">
        Champions
        <small>Most played in {year}</small>
      </h2>
      <div className="bx-panel bx-pl-pool" role="table" aria-label={`Champions played in ${year}`}>
        <div className="bx-pl-pool-h" role="row">
          <span role="columnheader">Champion</span>
          <span role="columnheader">Games</span>
          <span role="columnheader">Won</span>
        </div>
        {pool.map((p) => {
          const art = filed.get(p.champion);
          const rate = p.games ? Math.round((p.wins / p.games) * 100) : 0;
          return (
            <div key={p.champion} className="bx-pl-pool-r" role="row">
              <span role="rowheader">
                <Champ
                  // A champion in none of Bearing's drafts is looked for under its plain name,
                  // which is where most are filed.
                  champion={{
                    name: p.champion,
                    key: art?.key ?? p.champion.replace(/[^A-Za-z]/g, ""),
                  }}
                  patch={art?.patch ?? anyPatch}
                  size={30}
                />
                <b>{p.champion}</b>
              </span>
              <span role="cell">{p.games}</span>
              {/* The bar is the share won, nothing else: how often it was played is the number. */}
              <span role="cell" className="bx-pl-rate" title={`${p.wins} of ${p.games} won`}>
                <i aria-hidden>
                  <i style={{ width: `${rate}%` }} />
                </i>
                <b>{rate}%</b>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}
