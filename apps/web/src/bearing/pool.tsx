import { type Fate, type Match, type Pool, type Stage, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { scoreLine } from "../lib/view";
import type { Board } from "./board";
import { TreeDrawing } from "./bracket";
import { Duel } from "./chess/duel";
import { SeriesList } from "./chess/series";
import { Go } from "./links";
import { plainName, sideOf } from "./model";
import { MatchRow } from "./rows";
import { Heat, ShowAll } from "./stages";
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
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="bx-e-pair"
      data-on={followedAt(board, match) ? "" : undefined}
    >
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

/** A round as it is listed: its name and its matches, in the order the round has them. */
interface Listed {
  id: string;
  name: string;
  matches: Match[];
}

/** How many boards of a round are listed before the rest is asked for. */
const BOARDS = 10;
/** A stage of more rounds than this, or of long ones, lists each as a fold to open. */
const OPEN_ROUNDS = 3;

/** Whether the viewer follows someone at the board. */
function followedAt(board: Board, match: Match): boolean {
  return match.sides.some((s) => !!s.competitorId && board.atlas.followsCompetitor(s.competitorId));
}

/**
 * The boards of a round, a line each: the ones with someone the viewer follows first, then the
 * ones being played, then the rest in the round's order. A round of dozens shows its first few.
 */
function Boards({ matches, board }: { matches: Match[]; board: Board }) {
  const [all, setAll] = useState(false);
  const rank = (m: Match) => (followedAt(board, m) ? 0 : 2) + (m.status === "live" ? 0 : 1);
  const ordered = matches
    .map((match, index) => ({ match, index }))
    .sort((x, y) => rank(x.match) - rank(y.match) || x.index - y.index)
    .map((x) => x.match);
  const long = ordered.length > BOARDS + 4;
  const shown = long && !all ? ordered.slice(0, BOARDS) : ordered;
  return (
    <div className="bx-e-pairs">
      {shown.map((m) => (
        <PairRow key={m.id} match={m} board={board} />
      ))}
      {long ? <ShowAll open={all} onChange={setAll} count={ordered.length} what="games" /> : null}
    </div>
  );
}

/**
 * Rounds as folds: the round that matters now first and open, then the others, latest first,
 * each opened at a tap. What a fold holds is drawn only once it is open.
 */
function RoundFolds({ rounds, board, pairs }: { rounds: Listed[]; board: Board; pairs: boolean }) {
  const current =
    rounds.find((r) => r.matches.some((m) => m.status === "live")) ??
    rounds.findLast((r) => r.matches.some((m) => m.status === "finished")) ??
    rounds[0];
  const [opened, setOpened] = useState(() => new Set(current ? [current.id] : []));
  const ordered = [
    ...rounds.filter((r) => r === current),
    ...rounds.filter((r) => r !== current).reverse(),
  ];
  return (
    <div className="bx-e-folds">
      {ordered.map(({ id, name, matches }) => {
        const live = matches.filter((m) => m.status === "live").length;
        const done = matches.filter((m) => m.status === "finished").length;
        const open = opened.has(id);
        return (
          <details
            key={id}
            className="bx-e-fold"
            open={open}
            onToggle={(e) => {
              const now = e.currentTarget.open;
              if (now === open) return;
              setOpened((was) => {
                const next = new Set(was);
                if (now) next.add(id);
                else next.delete(id);
                return next;
              });
            }}
          >
            <summary>
              <b>
                {live ? <Ping /> : null}
                {name}
              </b>
              <span>
                {matches.length} games
                {live ? `, ${live} being played` : done === matches.length ? ", all played" : ""}
              </span>
              <ChevronDown size={18} aria-hidden />
            </summary>
            {!open ? null : pairs ? (
              <Boards matches={matches} board={board} />
            ) : (
              <div className="bx-rows bx-e-foldrows">
                {matches.map((m) => (
                  <MatchRow key={m.id} match={m} board={board} day inEvent />
                ))}
              </div>
            )}
          </details>
        );
      })}
    </div>
  );
}

/**
 * The rounds of a stage, in the order they are played. A few short rounds list their matches in
 * full. More of them, or long ones (a chess open has dozens of boards), are folds, and only the
 * round being played, or the latest one, is open; a long round lists its pairings a line each.
 */
export function Rounds({ stage, board }: { stage: Stage; board: Board }) {
  const rounds: Listed[] = stage.rounds
    .map((round) => ({
      id: round.id,
      name: round.name,
      matches: round.matchIds.flatMap((id) => board.atlas.match(id) ?? []),
    }))
    .filter((r) => r.matches.length);
  const long = rounds.some((r) => r.matches.length > 6);
  if (long || rounds.length > OPEN_ROUNDS)
    return <RoundFolds rounds={rounds} board={board} pairs={long} />;
  return (
    <>
      {rounds.map(({ id, name, matches }) => (
        <div key={id} className="bx-e-round">
          <h3 className="bx-cap">
            <span>{name}</span>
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

/**
 * An event played as matches whose matches are mostly a single game: a team league read board
 * by board, where now and then two players meet again in a later round. Its games are listed
 * by the round they were played in, as the rounds of an open are, each game a board of its own
 * that leads to its match. Where the matches are of several games, undefined.
 */
function roundsOfGames(matches: Match[]): Listed[] | undefined {
  const single = matches.filter((m) => Math.max(m.bestOf, m.games.length) <= 1).length;
  if (!matches.length || single < matches.length * 0.6) return undefined;
  const rounds = new Map<string, Listed & { at: string }>();
  for (const m of matches) {
    for (const game of m.games) {
      const key = game.ref?.split("/")[0] ?? game.label;
      const round = rounds.get(key) ?? {
        id: key || m.id,
        name: game.label || "Games",
        matches: [],
        at: game.startedAt ?? m.scheduledAt,
      };
      // The game as a match of one, for its line: its own state and result, the match's sides.
      const status =
        game.status === "live" ? "live" : game.status === "finished" ? "finished" : "scheduled";
      round.matches.push(m.games.length === 1 ? m : { ...m, games: [game], bestOf: 1, status });
      rounds.set(key, round);
    }
  }
  return [...rounds.values()].sort((x, y) => x.at.localeCompare(y.at));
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
                onFocus={onFocus}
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
              {stage.rounds.length > 1 && round.name !== stage.name ? <h3>{round.name}</h3> : null}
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
  if (stage.id === "matches") {
    const games = roundsOfGames(matches);
    if (games) return <RoundFolds rounds={games} board={board} pairs />;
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
  return <Rounds stage={stage} board={board} />;
}
