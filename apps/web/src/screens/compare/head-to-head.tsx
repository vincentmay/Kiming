import { Link } from "@tanstack/react-router";
import { hintGame } from "~/data/history";
import { gameReachWords, useCoverage } from "~/data/results";
import { Later } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import type { Board } from "~/view/board";
import { longDay } from "~/view/history-days";
import { capital } from "~/view/words";
import { Duel, Heads } from "./duel";
import { half, type Met, PACES } from "./meetings";
import { type Subject, year } from "./subject";
import { Timeline } from "./timeline";

/** As many meetings as can still be told apart as dots on a line. */
const DOTS = 60;

/** From this many meetings on, they are drawn through the years and counted by year and tier. */
const FEW = 3;

export function HeadToHead({
  board,
  A,
  B,
  met,
  hide,
  unit,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
  /** What one part of a series is called: maps, games. Absent where a meeting is one game. */
  unit?: string;
}) {
  const [all, setAll] = useFold("headToHead");
  const coverage = useCoverage(A.kind === "team" ? A.game : undefined);
  if (!met.length) return null;
  const since = met.at(-1)!.at.slice(0, 4);
  const reach =
    A.kind === "team" && A.game
      ? gameReachWords(
          board.atlas.discipline(A.game).name,
          coverage,
          new Date(board.now).getUTCFullYear(),
        )
      : "";
  const shown = all ? met : met.slice(0, 6);
  const sum = (i: 0 | 1) => met.reduce((s, m) => s + (m.score[i] ?? 0), 0);
  // One or two meetings are their rows and nothing more: a line with one dot on it and bars of
  // one against none would say the same thing four times.
  const few = met.length < FEW;
  return (
    <>
      {few ? null : (
        <>
          <h2 className="bx-h2">
            Head to head
            <small>since {since}</small>
          </h2>
          <div className="bx-panel bx-cmp-pad">
            {hide ? null : <Heads A={A} B={B} />}
            {/* Hundreds of games would be a cloud of dots: they are told by how they were played. */}
            {met.length > DOTS ? null : (
              <Timeline met={met} hide={hide} now={board.now} A={A} B={B} />
            )}
            {hide || A.game !== "chess"
              ? null
              : PACES.map(([pace, name]) => {
                  const of = met.filter((m) => m.archived?.speed === pace);
                  const won = (i: 0 | 1) => of.filter((m) => m.winner === i).length;
                  const drawn = of.length - won(0) - won(1);
                  return of.length ? (
                    <Duel
                      key={pace}
                      label={`${name} won${drawn ? `, ${drawn} drawn` : ""}`}
                      a={won(0)}
                      b={won(1)}
                    />
                  ) : null;
                })}
            {hide || !unit ? null : <Duel label={`${capital(unit)} won`} a={sum(0)} b={sum(1)} />}
          </div>
        </>
      )}
      <h2 className="bx-h2">
        {few ? "Head to head" : "Meetings"}
        {met.length > 6 ? (
          <More open={all} count={met.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-cmp-list">
        {shown.map((m, i) => (
          <MeetingRow
            key={m.matchId ?? `${m.at}-${i}`}
            m={m}
            board={board}
            hide={hide}
            A={A}
            B={B}
          />
        ))}
      </div>
      {reach ? <p className="bx-yr-note">{reach}</p> : null}
    </>
  );
}

function MeetingRow({
  m,
  board,
  hide,
  A,
  B,
}: {
  m: Met;
  board: Board;
  hide: boolean;
  A: Subject;
  B: Subject;
}) {
  // The record may have only the year, or the month, of an old game.
  const when = m.archived
    ? longDay(m.archived.day)
    : m.at.startsWith(year())
      ? board.times.date(m.at)
      : `${board.times.date(m.at)} ${m.at.slice(0, 4)}`;
  const pace = m.archived && PACES.find(([p]) => p === m.archived!.speed)?.[1];
  const body = (
    <>
      <span className="bx-cmp-mw">
        <b>{m.event || (m.archived ? "Event not on record" : "–")}</b>
        <small>
          {m.game ? <Meta facts={[fact.tag(board.atlas.discipline(m.game).short)]} /> : null}
          {pace ? <Meta facts={[pace, when]} /> : when}
          {m.tier ? <em data-t={m.tier}>{m.tier}-tier</em> : null}
        </small>
      </span>
      {hide ? (
        <Later size="s" />
      ) : (
        <span className="bx-cmp-ms" data-w={m.winner === 0 ? "a" : m.winner === 1 ? "b" : ""}>
          <b data-s="a">{half(m.score[0] ?? 0)}</b>
          <i>–</i>
          <b data-s="b">{half(m.score[1] ?? 0)}</b>
          <small aria-hidden>
            {m.winner === 0 ? A.side.label : m.winner === 1 ? B.side.label : "Draw"}
          </small>
        </span>
      )}
    </>
  );
  if (m.archived)
    return (
      <Link
        to="/game/$gameId"
        params={{ gameId: m.archived.id }}
        className="bx-cmp-mr"
        onClick={() => hintGame(m.archived!)}
      >
        {body}
      </Link>
    );
  return m.matchId ? (
    <Link to="/match/$matchId" params={{ matchId: m.matchId }} className="bx-cmp-mr">
      {body}
    </Link>
  ) : (
    <div className="bx-cmp-mr">{body}</div>
  );
}

/** The meetings of two organisations' teams, every game together, the latest first. */
export function HeadToHeadList({
  board,
  A,
  B,
  met,
  hide,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
}) {
  const [all, setAll] = useFold("headToHeadList");
  const list = [...met].sort((x, y) => y.at.localeCompare(x.at));
  const shown = all ? list : list.slice(0, 6);
  return (
    <>
      <h2 className="bx-h2">
        Head to head
        {list.length > 6 ? (
          <More open={all} count={list.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      {list.length < FEW ? null : (
        <div className="bx-panel bx-cmp-pad" style={{ marginBottom: 12 }}>
          {hide ? null : <Heads A={A} B={B} />}
          <Timeline met={list} hide={hide} now={board.now} A={A} B={B} />
        </div>
      )}
      <div className="bx-panel bx-cmp-list">
        {shown.map((m, i) => (
          <MeetingRow
            key={m.matchId ?? `${m.at}-${i}`}
            m={m}
            board={board}
            hide={hide}
            A={A}
            B={B}
          />
        ))}
      </div>
    </>
  );
}
