import { type Fate, type Match, type Pool, type Stage, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { scoreLine } from "../lib/view";
import type { Board } from "./board";
import { TreeDrawing } from "./bracket";
import { Duel } from "./chess/duel";
import { SeriesList } from "./chess/series";
import { Go } from "./links";
import { plainName, sideOf } from "./model";
import { MatchRow } from "./rows";
import { Heat } from "./stages";
import { RecordsGrid } from "./swiss";
import { StandingsTable } from "./table";
import { Disc, Flag, Later, Ping, Waiting } from "./ui";
import { FateMark } from "./way";

/** A pairing on one line, for rounds with many games: who played whom, and how it stands. */
function PairRow({ match, board }: { match: Match; board: Board }) {
  const view = board.view(match);
  const solo = view.discipline.competitor === "player";
  const single = match.bestOf === 1;
  const game = match.games[0];
  // A single game of chess is written the way chess writes it: White first.
  const first = solo && single ? (game?.firstSide ?? 0) : 0;
  const order = [first, 1 - first];
  const won = match.status === "finished" ? winnerOf(match) : undefined;
  const move = view.game?.chess?.move ?? game?.chess?.move;
  const result =
    won === undefined
      ? scoreLine(match)
      : !single
        ? scoreLine(match)
        : won === "draw"
          ? "½–½"
          : won === first
            ? "1–0"
            : "0–1";
  const side = (index: number, mirror: boolean) => {
    const s = view.sides[index];
    const player = s?.id ? board.atlas.player(s.id) : undefined;
    return (
      <span
        className="bx-e-pside"
        data-mirror={mirror ? "" : undefined}
        data-lost={typeof won === "number" && won !== index ? "" : undefined}
      >
        {solo ? <Flag country={player?.country} keep /> : s ? <Disc side={s} size={22} /> : null}
        <b>{s?.name ?? "TBD"}</b>
        {player?.title ? <i>{player.title}</i> : null}
        {player?.rating ? <small>{player.rating.value}</small> : null}
      </span>
    );
  };
  return (
    <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-e-pair">
      {side(order[0]!, false)}
      <span className="bx-e-pmid" data-live={view.live ? "" : undefined}>
        {view.live ? <Ping /> : null}
        {view.veiled && match.status !== "scheduled" ? (
          <Later size="s" />
        ) : view.live ? (
          move ? (
            `move ${move}`
          ) : (
            "live"
          )
        ) : match.status === "finished" ? (
          result
        ) : (
          board.times.clock(match.scheduledAt)
        )}
      </span>
      {side(order[1]!, true)}
    </Link>
  );
}

/**
 * The rounds of a stage, in the order they are played. A short round lists its matches in full.
 * A long one (a chess open has dozens of boards) lists pairings a line each, and only the round
 * being played, or the latest one, is open; the others open at a tap.
 */
export function Rounds({ stage, board }: { stage: Stage; board: Board }) {
  const rounds = stage.rounds
    .map((round) => ({
      round,
      matches: round.matchIds.flatMap((id) => board.atlas.match(id) ?? []),
    }))
    .filter((r) => r.matches.length);
  const long = rounds.some((r) => r.matches.length > 6);
  if (!long) {
    return (
      <>
        {rounds.map(({ round, matches }) => (
          <div key={round.id} className="bx-e-round">
            <h3 className="bx-cap">
              <span>{round.name}</span>
              <span>{matches.length} games</span>
            </h3>
            <div className="bx-rows">
              {matches.map((m) => (
                <MatchRow key={m.id} match={m} board={board} day inEvent />
              ))}
            </div>
          </div>
        ))}
      </>
    );
  }
  const current =
    rounds.find((r) => r.matches.some((m) => m.status === "live")) ??
    rounds.findLast((r) => r.matches.some((m) => m.status === "finished")) ??
    rounds[0];
  // The round that matters now first, then the rest, latest first.
  const ordered = [
    ...rounds.filter((r) => r === current),
    ...rounds.filter((r) => r !== current).reverse(),
  ];
  return (
    <div className="bx-e-folds">
      {ordered.map(({ round, matches }) => {
        const live = matches.filter((m) => m.status === "live").length;
        const done = matches.filter((m) => m.status === "finished").length;
        return (
          <details key={round.id} className="bx-e-fold" open={round === current?.round}>
            <summary>
              <b>
                {live ? <Ping /> : null}
                {round.name}
              </b>
              <span>
                {matches.length} games
                {live ? `, ${live} being played` : done === matches.length ? ", all played" : ""}
              </span>
            </summary>
            <div className="bx-e-pairs">
              {matches.map((m) => (
                <PairRow key={m.id} match={m} board={board} />
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}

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
  if (pool.shape === "records")
    return <RecordsGrid pool={pool} board={board} focus={focus} onFocus={onFocus} />;
  if (!matches.length) return <p className="bx-e-empty">This stage has not been drawn yet.</p>;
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
              <h3>{round.name}</h3>
              {heats.map((m) => (
                <Heat
                  key={m.id}
                  match={m}
                  board={board}
                  through={through}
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
  if (stage.id === "matches") return <SeriesList matches={matches} board={board} />;
  if (pool.shape === "duel") {
    return (
      <div className="bx-rows">
        {matches.map((m) => (
          <MatchRow key={m.id} match={m} board={board} day inEvent />
        ))}
      </div>
    );
  }
  return <Rounds stage={stage} board={board} />;
}
