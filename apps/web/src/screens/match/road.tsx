import { Link } from "@tanstack/react-router";
import { ChevronRight, Flag, Trophy } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import {
  formatPoints,
  type Match,
  type Pool,
  poolOf,
  readEvent,
  roundsOf,
  type Stakes,
  stakesOf,
  type TreeRead,
  winnerOf,
} from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Mini } from "~/parts/series/mini";
import { Block } from "~/ui/block";
import { Meta } from "~/ui/facts";
import type { Board } from "~/view/board";
import { scoreLine } from "~/view/live";
import { keepsResults, type MatchView } from "~/view/match";
import { roundNamed } from "~/view/rounds";
import { plainName, sideOf } from "~/view/side";
import { Outcome } from "./chance";

/**
 * The bracket around the match: the matches its sides came from, the match, and the one its
 * winner goes to, with what becomes of the loser under it.
 */
function TreeBit({
  tree,
  view,
  board,
  stakes,
}: {
  tree: TreeRead;
  view: MatchView;
  board: Board;
  stakes: Stakes;
}) {
  const { atlas } = board;
  const { match } = view;
  const ids = match.sides.map((s) => s.competitorId);
  const has = (m: Match, id: string | null) => !!id && m.sides.some((s) => s.competitorId === id);
  const feeders = Object.entries(tree.links)
    .filter(([, l]) => l.winner === match.id || l.loser === match.id)
    .map(([id]) => atlas.match(id))
    .filter((m): m is Match => !!m)
    // Of one round in the round's own order, whether or not it is known yet who came through.
    .sort((x, y) => {
      const [i, j] = [atlas.roundOf(x), atlas.roundOf(y)];
      return i && i === j
        ? i.matchIds.indexOf(x.id) - i.matchIds.indexOf(y.id)
        : ids.findIndex((id) => has(x, id)) - ids.findIndex((id) => has(y, id)) ||
            x.scheduledAt.localeCompare(y.scheduledAt);
    })
    .slice(0, 2);
  const link = tree.links[match.id];
  const next = link?.winner ? atlas.match(link.winner) : undefined;
  const drop = link?.loser ? atlas.match(link.loser) : undefined;
  const w = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
  const won = typeof w === "number" ? view.sides[w] : undefined;
  const lost = typeof w === "number" ? view.sides[1 - w] : undefined;
  /** How many wins a match is from the bracket's end: 0 for the final. */
  const left = (id: string): number => {
    const to = tree.links[id]?.winner;
    return to ? 1 + left(to) : 0;
  };
  // A source that files a whole bracket under "Matches" leaves the round to its place in it.
  const round = (m: Match) => {
    const name = roundNamed(atlas, m)?.name;
    if (name && !/^(matches|opening matches|round|games)$/i.test(name))
      return name.replace(/finals$/i, "final");
    const n = left(m.id);
    return ["Final", "Semifinal", "Quarterfinal"][n] ?? `Round of ${2 ** (n + 1)}`;
  };
  // Two of one round are numbered, as "Winner of Semifinal 2" names them.
  const numberOf = (m: Match) => {
    const same = atlas.roundOf(m);
    return feeders.length > 1 && feeders.every((f) => atlas.roundOf(f) === same)
      ? ` ${(same?.matchIds.indexOf(m.id) ?? 0) + 1}`
      : "";
  };
  // This one as well, while the next match still names it as the way to an open side.
  const same = atlas.roundOf(match)?.matchIds ?? [];
  const own =
    same.length > 1 && next?.sides.some((s) => !s.competitorId)
      ? ` ${same.indexOf(match.id) + 1}`
      : "";
  const title = !next && stakes.win === "Wins the event";
  return (
    <div className="bx-mp-tree" data-n={feeders.length ? 3 : 2}>
      {feeders.length ? (
        <>
          <div className="bx-mp-tree-col" data-n={feeders.length}>
            {feeders.map((m) => (
              <Mini key={m.id} m={m} board={board} caption={`${round(m)}${numberOf(m)}`} />
            ))}
          </div>
          <i className="bx-mp-join" data-n={feeders.length} aria-hidden />
        </>
      ) : null}
      <div className="bx-mp-tree-col">
        <Mini m={match} board={board} here caption={`${round(match)}${own}`} />
      </div>
      <i className="bx-mp-join" aria-hidden />
      <div className="bx-mp-tree-col">
        {next ? (
          <Mini m={next} board={board} caption={round(next)} />
        ) : title ? (
          <div className="bx-mp-mini bx-mp-title" data-won={won ? "" : undefined}>
            <small>Title</small>
            <span className="bx-mp-mini-in">
              <span>
                {won ? <Disc side={won} size={18} /> : <Trophy size={16} aria-hidden />}
                <b>{won ? won.label : "Champion"}</b>
              </span>
            </span>
          </div>
        ) : stakes.win ? (
          <Outcome up words={stakes.win} side={won} />
        ) : null}
        {stakes.lose ? <Outcome words={stakes.lose} side={lost} to={drop} /> : null}
      </div>
    </div>
  );
}

/**
 * A round of a Swiss stage: the record both sides bring to the match, and what a win and a
 * defeat make of it, with who got which once it is played.
 */
function RecordBit({ pool, view, stakes }: { pool: Pool; view: MatchView; stakes: Stakes }) {
  const { match } = view;
  const column = pool.records?.columns.find((c) =>
    c.buckets.some((b) => b.matchIds.includes(match.id)),
  );
  const bucket = column?.buckets.find((b) => b.matchIds.includes(match.id));
  if (!column || !bucket || !stakes.win || !stakes.lose) return null;
  const w = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
  const won = typeof w === "number" ? view.sides[w] : undefined;
  const lost = typeof w === "number" ? view.sides[1 - w] : undefined;
  return (
    <div className="bx-mp-rec">
      <span className="bx-mp-rec-at">
        <b>
          {bucket.wins}–{bucket.losses}
        </b>
        <small>Round {column.round}</small>
      </span>
      <span className="bx-mp-rec-to">
        <Outcome up words={stakes.win.replace(/^Moves to /, "")} side={won} />
        <Outcome words={stakes.lose.replace(/^Plays on at /, "")} side={lost} />
      </span>
    </div>
  );
}

/** A table the match is played for: the rows around its two sides, theirs marked. */
/** A table of eight or fewer is whole; a longer one shows the stretch the two sides are in. */
function stretchOf(rows: { competitorId: string }[], match: Match): [number, number] {
  const ids = new Set(match.sides.map((s) => s.competitorId));
  const at = rows.flatMap((r, i) => (ids.has(r.competitorId) ? [i] : []));
  return rows.length <= 8 || !at.length
    ? [0, rows.length]
    : [Math.max(0, Math.min(...at) - 1), Math.min(rows.length, Math.max(...at) + 2)];
}

function TableBit({ pool, view, board }: { pool: Pool; view: MatchView; board: Board }) {
  const { atlas } = board;
  const rows = pool.table?.rows ?? [];
  const ids = new Set(view.match.sides.map((s) => s.competitorId));
  const at = rows.flatMap((r, i) => (ids.has(r.competitorId) ? [i] : []));
  // Before anyone has played, everyone is first with nothing: no table yet.
  if (!rows.length || !at.length || rows.every((r) => !r.wins && !r.losses && !r.points))
    return null;
  const [from, to] = stretchOf(rows, view.match);
  const points = pool.table?.by === "points";
  return (
    <div className="bx-mp-tbl">
      {rows.slice(from, to).map((r) => {
        const kind = atlas.competitor(r.competitorId)?.kind ?? "team";
        return (
          <Go
            key={r.competitorId}
            to={{ kind, id: r.competitorId }}
            className="bx-mp-tblr"
            data-k={ids.has(r.competitorId) ? "here" : undefined}
          >
            <span>{r.rank}</span>
            <Disc side={sideOf(atlas, r.competitorId)} size={20} />
            <b>{plainName(atlas, r.competitorId)}</b>
            <em>{points ? formatPoints(r.points) : `${r.wins}–${r.losses}`}</em>
          </Go>
        );
      })}
    </div>
  );
}

/** The part of its event a match is in, as read from the event: its pool, its tree, its stakes. */
function placeOf(event: ReturnType<typeof readEvent>, match: Match) {
  const pool = event ? poolOf(event, match.id)?.pool : undefined;
  const tree = pool?.trees.find((t) => roundsOf(t).some((r) => r.matchIds.includes(match.id)));
  return { pool, tree, stakes: event ? stakesOf(event, match.id) : {} };
}

/**
 * Where the match sits in its event, drawn: the stretch of the bracket, the Swiss records or the
 * table around it. The event itself is named, and opened, in the top card. A side still open is
 * told by the match that decides it, where no bracket shows that one. Nothing where the stage
 * says none of this.
 */
export function Road({ view, board }: { view: MatchView; board: Board }) {
  const { atlas, now, times } = board;
  const { match } = view;
  const event = useMemo(
    () => readEvent(atlas, match.tournamentId, now),
    [atlas, match.tournamentId, now],
  );
  const { pool, tree, stakes } = placeOf(event, match);
  let drawing: ReactNode = null;
  /** The drawing is a table: what its figures are. */
  let table: string[] | undefined;
  if (pool && tree && tree.third !== match.id && view.sides.length === 2)
    drawing = <TreeBit tree={tree} view={view} board={board} stakes={stakes} />;
  // Records and tables add results up: with one of them kept hidden, neither is drawn.
  else if (pool && keepsResults(pool.matches)) drawing = null;
  else if (pool?.records) drawing = <RecordBit pool={pool} view={view} stakes={stakes} />;
  else if (pool?.table?.rows.some((r) => r.wins || r.losses || r.points)) {
    drawing = <TableBit pool={pool} view={view} board={board} />;
    const of = pool.table.rows.length;
    const shown = stretchOf(pool.table.rows, match);
    table = [
      shown[1] - shown[0] < of ? `${shown[1] - shown[0]} of ${of} shown` : "",
      pool.table.by === "points" ? "Points" : "Won–lost",
    ];
  }
  /** No drawing, only the words of what a win and a defeat lead to. */
  const worded = !drawing && !!(stakes.win || stakes.lose);
  if (worded) {
    const w = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
    drawing = (
      <div className="bx-mp-rec-to">
        {stakes.win ? (
          <Outcome up words={stakes.win} side={typeof w === "number" ? view.sides[w] : undefined} />
        ) : null}
        {stakes.lose ? (
          <Outcome
            words={stakes.lose}
            side={typeof w === "number" ? view.sides[1 - w] : undefined}
          />
        ) : null}
      </div>
    );
  }
  // A field (a Trackmania cup round) goes on to its next round, where that is known.
  const ahead = !drawing && match.next?.winner ? atlas.match(match.next.winner) : undefined;
  // A side still open, and no bracket to show it: the match that decides it.
  const deciding =
    match.status === "scheduled" && !tree
      ? atlas
          .matchesOf(match.tournamentId)
          .filter(
            (m) =>
              (m.next?.winner === match.id || m.next?.loser === match.id) &&
              m.status !== "finished" &&
              !m.sides.some(
                (x) => x.competitorId && match.sides.some((y) => y.competitorId === x.competitorId),
              ),
          )
      : [];
  const when = (m: Match) => `${times.day(m.scheduledAt, now)}, ${times.clock(m.scheduledAt)}`;
  const row = (m: Match, title: string, line: string) => (
    <Link key={m.id} to="/match/$matchId" params={{ matchId: m.id }} className="bx-mp-li">
      <span className="bx-mp-ic">
        <Flag size={16} aria-hidden />
      </span>
      <span className="bx-mp-t">
        <b>{title}</b>
        <small>{line}</small>
      </span>
      <ChevronRight size={18} className="bx-mp-go" aria-hidden />
    </Link>
  );
  if (!drawing && !ahead && !deciding.length) return null;
  return (
    <>
      {deciding.length ? (
        <Block cap="Still to be decided">
          {deciding.map((m) => {
            const v = board.view(m);
            const names = v.sides.map((x) => x.name).join(v.solo ? ", " : " vs ");
            const through = v.solo
              ? v.tournament.stages.find((s) => s.id === m.stageId)?.rules?.advancePerMatch
              : undefined;
            const lead = v.standings[0];
            return row(
              m,
              v.solo
                ? `${through && through > 1 ? `The first ${through}` : "The winner"} of ${v.where}`
                : `${m.next?.winner === match.id ? "The winner of" : "The loser of"} ${names}`,
              m.status !== "live"
                ? v.solo
                  ? `${when(m)} · ${names}`
                  : when(m)
                : v.veiled
                  ? "Being played now"
                  : v.solo
                    ? `Being played now${lead?.points ? `, ${lead.side.name} leads with ${lead.points} points` : ""}`
                    : `Being played now, ${scoreLine(m)}`,
            );
          })}
        </Block>
      ) : null}
      {drawing || ahead ? (
        <Block
          cap={
            table
              ? "Standings"
              : worded
                ? match.status === "finished"
                  ? "What it decided"
                  : "What it decides"
                : drawing
                  ? (pool?.kind ?? "What it decides")
                  : "Next"
          }
          aside={table ? <Meta facts={table} /> : undefined}
        >
          {drawing ? <div className="bx-mp-road">{drawing}</div> : null}
          {ahead
            ? row(ahead, roundNamed(atlas, ahead)?.name ?? "The next round", when(ahead))
            : null}
        </Block>
      ) : null}
    </>
  );
}
