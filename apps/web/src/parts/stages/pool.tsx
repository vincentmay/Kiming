import type { Fate, Pool } from "@bearing/domain";
import { Duel } from "~/parts/chess/duel";
import { SeriesList } from "~/parts/chess/series";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { MatchRow } from "~/parts/rows/match-row";
import { FateMark } from "./fate-mark";
import { Waiting } from "~/ui/waiting";
import type { Board } from "~/view/board";
import { keepsResults } from "~/view/match";
import { heat } from "~/view/rounds";
import { plainName, sideOf } from "~/view/side";
import { teamsIn } from "~/view/team-matches";
import { TreeDrawing } from "./bracket/bracket";
import { Heat } from "./heat";
import { RoundFolds, Rounds, roundsOfGames, settled } from "./rounds";
import { StandingsTable } from "./standings/standings";
import { RecordsGrid } from "./swiss";

/**
 * What came of a pool, where its drawing does not say it by itself: who went where, and who
 * went out. A bracket that is one group of several ends in several places at once.
 */
function Outcome({ pool, board }: { pool: Pool; board: Board }) {
  const { atlas } = board;
  const groups = new Map<string, { fate: Fate; ids: string[] }>();
  for (const id of pool.field) {
    const fate = pool.fates[id];
    if (!fate || fate.state === "in" || fate.state === "won") continue;
    const key = fate.state === "through" ? `to ${fate.to ?? ""}` : "out";
    const group = groups.get(key) ?? { fate, ids: [] };
    group.ids.push(id);
    groups.set(key, group);
  }
  const list = [...groups.values()].sort(
    (x, y) => Number(x.fate.state === "out") - Number(y.fate.state === "out"),
  );
  if (!list.some((g) => g.fate.state === "through")) return null;
  // Everyone playing on in the league says nothing of who won what here.
  if (list.length === 1 && list[0]!.ids.length === pool.field.length) return null;
  return (
    <div className="bx-oc">
      {list.map(({ fate, ids }) => (
        <div key={`${fate.state}${fate.to ?? ""}`} className="bx-oc-row" data-k={fate.state}>
          <span>
            <FateMark fate={fate} />
            {fate.state === "through" ? (fate.to ? `To ${fate.to}` : "Through") : "Out"}
          </span>
          <div>
            {ids.map((id) => (
              <Go key={id} to={{ kind: atlas.competitor(id)?.kind ?? "team", id }}>
                <Disc side={sideOf(atlas, id)} size={20} />
                <b>{plainName(atlas, id)}</b>
              </Go>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A pool drawn for the shape it is played in. */
export function PoolDrawing({
  pool,
  last,
  board,
  wide,
  focus,
  onFocus,
}: {
  pool: Pool;
  /** The last step of its event: what comes of it is the final places, said elsewhere. */
  last: boolean;
  board: Board;
  wide: boolean;
  /** The competitor being followed through the event, marked in every drawing. */
  focus?: string;
  onFocus: (id: string | undefined) => void;
}) {
  const { matches, stage } = pool;
  // The stage's matches may be on their way: an event from weeks back asks for them by name.
  if (!matches.length && board.loading) return <Waiting inner at="tournament" />;
  // A table or a grid of records adds up results that are kept hidden. The rounds stand in its
  // place, each score behind a tap of its own.
  if ((pool.shape === "records" || pool.shape === "table") && keepsResults(matches))
    return (
      <>
        <p className="bx-e-empty">The standings are hidden with the scores.</p>
        <Rounds pool={pool} board={board} />
      </>
    );
  if (pool.shape === "records")
    return <RecordsGrid pool={pool} board={board} focus={focus} onFocus={onFocus} />;
  if (!matches.length) return <p className="bx-e-empty">The pairings are not out yet.</p>;
  if (pool.shape === "table")
    return <StandingsTable pool={pool} board={board} focus={focus} onFocus={onFocus} />;
  if (pool.shape === "tree") {
    const many = pool.trees.length > 1;
    return (
      <>
        <div className={many ? "bx-trees" : undefined}>
          {pool.trees.map((tree, i) => (
            <div key={i} className="bx-panel bx-e-pad">
              {tree.title ? <h3 className="bx-tree-h">{tree.title}</h3> : null}
              <TreeDrawing
                pool={pool}
                tree={tree}
                board={board}
                wide={wide && !many}
                focus={focus}
              />
            </div>
          ))}
        </div>
        {last ? null : <Outcome pool={pool} board={board} />}
      </>
    );
  }
  if (pool.shape === "heats") {
    const through = stage.rules?.advancePerMatch ?? 1;
    // The event's last stage: its last round's first place wins the event.
    const final = pool.tournament.stages.at(-1)?.id === stage.id;
    return (
      <div className="bx-e-cup">
        {stage.rounds.map((round) => {
          const heats = round.matchIds.flatMap((id) => board.atlas.match(id) ?? []);
          return heats.length ? (
            <div key={round.id} className="bx-e-heats">
              {/* A stage of one round is named by its heading already ("Division 1"). */}
              {/* Nor is a round whose heats carry its name themselves ("Quarterfinal A"). */}
              {stage.rounds.length > 1 &&
              round.name !== stage.name &&
              !heat(board.atlas, heats[0]!).startsWith(round.name.replace(/s$/, "")) ? (
                <h3>{round.name}</h3>
              ) : null}
              {heats.map((m) => (
                <Heat
                  key={m.id}
                  match={m}
                  board={board}
                  through={through}
                  focus={focus}
                  final={final && round === stage.rounds.at(-1)}
                />
              ))}
            </div>
          ) : null;
        })}
      </div>
    );
  }
  // One match that is the whole stage: a title match, drawn large.
  if (pool.shape === "duel" && matches[0] && board.view(matches[0]).discipline.id === "chess")
    return <Duel match={matches[0]} board={board} />;
  // An event played as matches: each written the way chess writes one.
  if (stage.id === "matches") {
    const games = roundsOfGames(matches);
    if (games)
      return (
        <RoundFolds rounds={settled(pool, games)} board={board} pairs teamOf={teamsIn(pool)} />
      );
    return <SeriesList matches={matches} board={board} />;
  }
  if (pool.shape === "duel") {
    return (
      <div className="bx-rows">
        {matches.map((m) => (
          <MatchRow key={m.id} match={m} board={board} day inEvent />
        ))}
      </div>
    );
  }
  return <Rounds pool={pool} board={board} />;
}
