import {
  type Fate,
  formatPoints,
  type Match,
  type Pool,
  type Tournament,
  winnerOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { scoreLine } from "~/view/live";
import type { Board } from "~/view/board";
import { TreeDrawing } from "./bracket";
import { Duel } from "~/parts/chess/duel";
import { SeriesList } from "~/parts/chess/series";
import { Go } from "~/parts/links";
import { heat } from "~/view/rounds";
import { keepsResults } from "~/view/match";
import { plainName, sideOf } from "~/view/side";
import { MatchRow, useKept, useKeptValue } from "~/parts/rows/match-row";
import { Heat, ShowAll } from "./grids";
import { RecordsGrid } from "./swiss";
import { StandingsTable, boardPoints, repeated } from "./standings";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { Later } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Waiting } from "~/ui/waiting";
import { FateMark } from "~/screens/event/way";

/** A pairing on one line, for rounds with many games: who played whom, and how it stands. */
function PairRow({ match, board, left }: { match: Match; board: Board; left?: number }) {
  const view = board.view(match);
  const solo = view.discipline.competitor === "player";
  const single = match.bestOf === 1;
  const game = match.games[0];
  // A single game of chess is written the way chess writes it: White first.
  // A board of a team match keeps each team on its side; who had White is marked.
  const white = game?.firstSide ?? 0;
  const first = left ?? (solo && single ? white : 0);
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
        {left !== undefined && single ? (
          <em
            className="bx-e-pc"
            data-c={index === white ? "w" : "b"}
            title={index === white ? "White" : "Black"}
          />
        ) : null}
        <b>{s?.name ?? "To be decided"}</b>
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
        ) : match.lapsed ? (
          <span title="No result on record">–</span>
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
function Boards({
  matches,
  board,
  leftOf,
}: {
  matches: Match[];
  board: Board;
  /** Which side of each board is drawn on the left, where it is not White. */
  leftOf?: (m: Match) => number;
}) {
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
        <PairRow key={m.id} match={m} board={board} left={leftOf?.(m)} />
      ))}
      {long ? <ShowAll open={all} onChange={setAll} count={ordered.length} what="games" /> : null}
    </div>
  );
}

/** Who plays for which team, by competitor id: from the teams' own table, the organiser's, then the boards. */
function teamsOf(
  tournament: Tournament,
  matches: Match[],
): (m: Match, side: number) => string | undefined {
  const by = new Map<string, string>();
  for (const t of tournament.teams ?? []) for (const id of t.playerIds) by.set(id, t.name);
  for (const s of tournament.standings ?? [])
    if (s.team && !by.has(s.competitorId)) by.set(s.competitorId, s.team);
  for (const m of matches)
    m.sides.forEach((s, i) => {
      const team = m.teams?.[i];
      if (team && s.competitorId && !by.has(s.competitorId)) by.set(s.competitorId, team);
    });
  return (m, side) => m.teams?.[side] ?? by.get(m.sides[side]?.competitorId ?? "");
}

/** A team event's teams, where most of its boards are known to be between two of them. */
function teamsIn(pool: Pool): ((m: Match, side: number) => string | undefined) | undefined {
  if (!pool.opaque) return undefined;
  const teamOf = teamsOf(pool.tournament, pool.matches);
  const known = pool.matches.filter((m) => teamOf(m, 0) && teamOf(m, 1)).length;
  return known >= pool.matches.length * 0.8 ? teamOf : undefined;
}

interface TeamMatch {
  key: string;
  teams: [string, string];
  boards: Match[];
  score: [number, number];
  /** Boards still to be played or being played. */
  open: number;
  /** Boards with a result. The rest ended without one: forfeits, results never entered. */
  scored: number;
  live: number;
}

/** The boards of a round of a team event, as the matches between teams they make up. */
function teamMatchesOf(
  matches: Match[],
  teamOf: (m: Match, side: number) => string | undefined,
): { matches: TeamMatch[]; loose: Match[] } {
  const found = new Map<string, TeamMatch>();
  const loose: Match[] = [];
  const twice = new Set(repeated(matches));
  for (const m of matches) {
    if (twice.has(m)) continue;
    const a = teamOf(m, 0);
    const b = teamOf(m, 1);
    if (!a || !b || a === b) {
      loose.push(m);
      continue;
    }
    const key = [a, b].sort().join("\u0000");
    const tm = found.get(key) ?? {
      key,
      teams: [a, b],
      boards: [],
      score: [0, 0],
      open: 0,
      scored: 0,
      live: 0,
    };
    const flip = tm.teams[0] !== a;
    const pts = boardPoints(m);
    if (pts) {
      tm.score[0] += pts[flip ? 1 : 0];
      tm.score[1] += pts[flip ? 0 : 1];
      tm.scored += 1;
    } else if (m.status !== "finished" && !m.lapsed && !m.withdrawn) tm.open += 1;
    if (m.status === "live") tm.live += 1;
    tm.boards.push(m);
    found.set(key, tm);
  }
  return { matches: [...found.values()], loose };
}

/** One match between teams: the teams and how the boards add up, opened to show the boards. */
function TeamMatchRow({
  tm,
  board,
  teamOf,
}: {
  tm: TeamMatch;
  board: Board;
  teamOf: (m: Match, side: number) => string | undefined;
}) {
  // The boards of a match are pages of their own: back from one, the match is still open.
  const [open, setOpen] = useKept(`tm:${tm.boards[0]?.id ?? tm.key}`);
  const [a, b] = tm.score;
  // Level is a draw only where every board has its result.
  const whole = tm.scored === tm.boards.length;
  const half = tm.boards.length / 2;
  // Who has it: more than half the boards' points can no longer be caught.
  const won = a > half ? 0 : b > half ? 1 : whole && a === b ? "draw" : undefined;
  const veiled = tm.boards.some((m) => board.view(m).veiled && m.status !== "scheduled");
  const side = (i: 0 | 1) => (
    <span
      className="bx-e-tside"
      data-mirror={i ? "" : undefined}
      data-lost={typeof won === "number" && won !== i ? "" : undefined}
    >
      <b>{tm.teams[i]}</b>
    </span>
  );
  return (
    <div className="bx-e-tm" data-open={open ? "" : undefined}>
      <button
        type="button"
        className="bx-e-tmrow"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {side(0)}
        <span className="bx-e-tmid" data-live={tm.live ? "" : undefined}>
          {tm.live ? <Ping /> : null}
          {veiled ? (
            <Later size="s" />
          ) : tm.open === tm.boards.length && !tm.live ? (
            board.times.clock(tm.boards[0]!.scheduledAt)
          ) : !tm.scored && !tm.open ? (
            "–"
          ) : (
            `${formatPoints(a)}–${formatPoints(b)}`
          )}
          {!veiled && tm.open && tm.open < tm.boards.length ? <small>{tm.open} on</small> : null}
        </span>
        {side(1)}
        <ChevronRight size={16} aria-hidden />
      </button>
      {open ? (
        <Boards
          matches={tm.boards}
          board={board}
          leftOf={(m) => (teamOf(m, 0) === tm.teams[0] ? 0 : 1)}
        />
      ) : null}
    </div>
  );
}

/** A round of a team event: its team matches, the ones being played first, each a line that opens. */
function TeamBoards({
  matches,
  board,
  teamOf,
}: {
  matches: Match[];
  board: Board;
  teamOf: (m: Match, side: number) => string | undefined;
}) {
  const read = teamMatchesOf(matches, teamOf);
  const ordered = read.matches
    .map((tm, index) => ({ tm, index }))
    .sort((x, y) => Number(!x.tm.live) - Number(!y.tm.live) || x.index - y.index)
    .map((x) => x.tm);
  return (
    <div className="bx-e-tms">
      {ordered.map((tm) => (
        <TeamMatchRow key={tm.key} tm={tm} board={board} teamOf={teamOf} />
      ))}
      {read.loose.length ? <Boards matches={read.loose} board={board} /> : null}
    </div>
  );
}

/**
 * The rounds of a stage that is over: a board its source still calls "being played" or "to
 * come" is one whose end it never told, and is drawn as one without a result.
 */
function settled(pool: Pool, rounds: Listed[]): Listed[] {
  if (pool.state !== "done") return rounds;
  const lapse = (m: Match): Match =>
    m.status === "finished" ? m : { ...m, status: "scheduled", lapsed: true };
  return rounds.map((r) => ({ ...r, matches: r.matches.map(lapse) }));
}

/**
 * Rounds as folds: the round that matters now first and open, then the others, latest first,
 * each opened at a tap. What a fold holds is drawn only once it is open.
 */
function RoundFolds({
  rounds,
  board,
  pairs,
  teamOf,
}: {
  rounds: Listed[];
  board: Board;
  pairs: boolean;
  /** A team event's: its boards are drawn as the team matches they make up. */
  teamOf?: (m: Match, side: number) => string | undefined;
}) {
  const current =
    rounds.find((r) => r.matches.some((m) => m.status === "live")) ??
    rounds.findLast((r) => r.matches.some((m) => m.status === "finished")) ??
    rounds[0];
  const [opened, setOpened] = useKeptValue(
    `rounds:${rounds[0]?.matches[0]?.id ?? ""}`,
    () => new Set(current ? [current.id] : []),
  );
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
              const next = new Set(opened);
              if (now) next.add(id);
              else next.delete(id);
              setOpened(next);
            }}
          >
            <summary>
              <b>
                {live ? <Ping /> : null}
                {name}
                {matches[0] ? <small>{board.times.date(matches[0].scheduledAt)}</small> : null}
              </b>
              <span>
                {teamOf
                  ? `${teamMatchesOf(matches, teamOf).matches.length} matches, ${matches.length - repeated(matches).length} boards`
                  : `${matches.length} games`}
                {live
                  ? `, ${live} being played`
                  : done && done < matches.length
                    ? `, ${done} played`
                    : ""}
              </span>
              <ChevronDown size={18} aria-hidden />
            </summary>
            {!open ? null : teamOf ? (
              <TeamBoards matches={matches} board={board} teamOf={teamOf} />
            ) : pairs ? (
              <Boards matches={matches} board={board} />
            ) : (
              <div className="bx-rows bx-e-foldrows">
                {matches.map((m) => (
                  <MatchRow key={m.id} match={m} board={board} day inEvent above={[name]} />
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
export function Rounds({ pool, board }: { pool: Pool; board: Board }) {
  const { stage } = pool;
  const named = stage.rounds
    .map((round) => ({
      id: round.id,
      name: round.name,
      matches: round.matchIds.flatMap((id) => board.atlas.match(id) ?? []),
    }))
    .filter((r) => r.matches.length);
  // A source that files a whole stage as one round: a day at a time, as it was played.
  const days = new Map<string, Match[]>();
  if (named.length === 1 && named[0]!.matches.length > 16)
    for (const m of named[0]!.matches) {
      const key = board.times.dayKey(m.scheduledAt);
      days.set(key, [...(days.get(key) ?? []), m]);
    }
  const rounds: Listed[] = settled(
    pool,
    days.size > 1
      ? [...days]
          .sort(([x], [y]) => x.localeCompare(y))
          .map(([id, matches], i) => ({ id, name: `Day ${i + 1}`, matches }))
      : named,
  );
  const long = rounds.some((r) => r.matches.length > 6);
  const teamOf = teamsIn(pool);
  if (teamOf) return <RoundFolds rounds={rounds} board={board} pairs teamOf={teamOf} />;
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
              <MatchRow key={m.id} match={m} board={board} day inEvent above={[name]} />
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
