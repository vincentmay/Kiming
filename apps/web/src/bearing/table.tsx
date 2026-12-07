import {
  type Pool,
  type TableResult,
  type TableRow,
  type Tournament,
  formatPoints,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { type CSSProperties, Fragment, useContext, useRef, useState } from "react";
import type { Board } from "./board";
import { LeadsOfPlace } from "./leads";
import { Go } from "./links";
import { plainName, sideOf } from "./model";
import { CrossTable, ShowAll } from "./stages";
import { useWidth } from "./swiss";
import { Disc, Flag, Ping, Segmented } from "./ui";
import { FateMark } from "./way";

/** How many rows of a long table are shown before the rest is asked for. */
const TOP = 12;
/** The width one result takes in a row's strip. */
const CELL = 22;

/** One result in a row's strip: a dot that says won, drawn or lost, and leads to the match. */
function Cell({
  result,
  who,
  board,
  unseen,
}: {
  result: TableResult | undefined;
  who: string;
  board: Board;
  /** A round played with no game of this row on record: not broadcast, a bye, a late start. */
  unseen?: boolean;
}) {
  if (unseen)
    return (
      <span className="bx-st-cell" title="No game on record">
        <i data-k="none" />
      </span>
    );
  // A round still to be played, or one this row sat out.
  if (!result)
    return (
      <span className="bx-st-cell">
        <i data-k="next" />
      </span>
    );
  const other = plainName(board.atlas, result.opponent);
  const words =
    result.result === "W"
      ? `${who} beat ${other}`
      : result.result === "L"
        ? `${who} lost to ${other}`
        : result.result === "D"
          ? `${who} drew with ${other}`
          : result.result === "live"
            ? `${who} against ${other}, being played`
            : result.result === "hidden"
              ? `${who} against ${other}, score hidden`
              : `${who} against ${other}, to come`;
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: result.matchId }}
      className="bx-st-cell"
      title={words}
      aria-label={words}
      onClick={(e) => e.stopPropagation()}
    >
      {result.result === "live" ? <Ping /> : <i data-k={result.result} />}
    </Link>
  );
}

/**
 * Standings: a row for everyone, in order, with what the table counts and then every result in
 * the order it was played, so that the table also tells how each one got to where they stand.
 * Rows that are through are marked, and say where to; rows that are out step back.
 *
 * It serves a round robin, a league season and a Swiss counted in points alike. Where everyone
 * meets everyone once, the same results can be read head to head instead. A row is pressed to
 * follow whoever it is through the event.
 */
export function StandingsTable({
  pool,
  board,
  focus,
  onFocus,
}: {
  pool: Pool;
  board: Board;
  focus?: string;
  onFocus: (id: string | undefined) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [all, setAll] = useState(false);
  const [view, setView] = useState<"rounds" | "versus">("rounds");
  // What each place leads to, where the event is a step of a season.
  const leadsAt = useContext(LeadsOfPlace);
  const table = pool.table;
  if (!table) return null;
  const { atlas } = board;
  const team = table.by === "wins";
  const unit = atlas.discipline(pool.tournament.discipline).unit.many;
  const fates = pool.fates;
  const through = table.rows.filter((r) => fates[r.competitorId]?.state === "through");
  const places = new Set(through.map((r) => fates[r.competitorId]?.to));
  // Where everyone goes on to the same place it is said once; where places differ, row by row.
  const sifted = through.length > 0 && through.length < table.rows.length;
  const each = through.length > 0 && places.size > 1;
  const versus =
    !team && table.kind === "round-robin" && table.times === 1 && table.rows.length <= 14;
  // The name comes first: the strip of results takes the room that is left. Every result
  // where they fit, in smaller dots if need be; else the latest few.
  const wide = width >= 560;
  // On a phone the name has its row to itself, and the strip goes under it, as wide as the name.
  const room = wide
    ? width - (30 + 130 + 48 + 76 + (each ? 100 : 30) + 72)
    : width - (24 + 8 + 20 + (each ? 100 : 0));
  const cell =
    table.rounds * CELL <= room ? CELL : table.rounds * 18 <= room ? 18 : wide ? CELL : 19;
  const cells = Math.max(3, Math.min(table.rounds, Math.floor(room / cell) || 5));

  const long = table.rows.length > TOP + 4;
  const shown = (row: TableRow, index: number) =>
    !long ||
    all ||
    index < TOP ||
    row.competitorId === focus ||
    atlas.followsCompetitor(row.competitorId);
  const rows = table.rows
    .map((row, index) => ({ row, index }))
    .filter((x) => shown(x.row, x.index));
  const played = table.rows.some((r) => r.played > 0);
  // A Swiss of an open, of whose boards only the top ones are broadcast: each result stands in
  // its own round, and a round played whose game the source did not carry is marked so, rather
  // than the next result moving up into its place.
  const slot = new Map(
    pool.stage.rounds.flatMap((round, i) => round.matchIds.map((id) => [id, i] as const)),
  );
  const byRound =
    !team &&
    pool.stage.rounds.length === table.rounds &&
    table.rows.every((r) => r.results.every((x) => slot.has(x.matchId)));
  const begun = new Set(
    byRound
      ? table.rows.flatMap((r) =>
          r.results.filter((x) => x.result !== "next").map((x) => slot.get(x.matchId)!),
        )
      : [],
  );
  const reached = byRound
    ? Math.max(-1, ...table.rows.flatMap((r) => r.results.map((x) => slot.get(x.matchId)!)))
    : -1;
  const stripOf = (row: TableRow): { result?: TableResult; unseen?: boolean }[] => {
    if (!byRound) return row.results.slice(-cells).map((result) => ({ result }));
    const out: { result?: TableResult; unseen?: boolean }[] = Array.from(
      { length: table.rounds },
      (_, i) => ({ unseen: begun.has(i) }),
    );
    for (const result of row.results) out[slot.get(result.matchId)!] = { result };
    // The latest rounds paired, not rounds still to be: the same for every row, as columns.
    return out.slice(0, reached + 1).slice(-cells);
  };
  // What the table counts of each row, where its games are all on hand: an organiser's points
  // over games some of which were not broadcast are not so many won, drawn and lost.
  const counted = (row: TableRow) => row.wins + row.draws + row.losses >= row.played;

  return (
    <div className="bx-st-wrap" ref={frame}>
      {versus ? (
        <div className="bx-st-top">
          <Segmented
            label="How the results are laid out"
            value={view}
            onChange={setView}
            options={[
              { value: "rounds", label: "By round" },
              { value: "versus", label: "Head to head" },
            ]}
          />
        </div>
      ) : null}
      {versus && view === "versus" ? (
        <div className="bx-panel bx-e-pad">
          <CrossTable stage={pool.stage} tournament={pool.tournament} board={board} />
        </div>
      ) : (
        <div
          className="bx-st"
          data-team={team ? "" : undefined}
          data-narrow={wide ? undefined : ""}
          style={{ "--cells": cells, "--cell": `${cell}px` } as CSSProperties}
        >
          <div className="bx-st-head">
            <span />
            <span />
            <span>{team ? "W–L" : "Pts"}</span>
            <span className="bx-st-wide">{team ? unit : ""}</span>
            <span className="bx-st-strip">{cells < table.rounds ? "Latest" : ""}</span>
            <span />
          </div>
          {rows.map(({ row, index }, at) => {
            const id = row.competitorId;
            const fate = fates[id];
            const c = atlas.competitor(id);
            const who = plainName(atlas, id);
            const gap = at > 0 && rows[at - 1]!.index !== index - 1;
            const strip = stripOf(row);
            return (
              <div
                key={id}
                className="bx-st-row"
                data-k={
                  !sifted
                    ? undefined
                    : fate?.state === "through"
                      ? "in"
                      : fate?.state === "out"
                        ? "out"
                        : undefined
                }
                data-gap={gap ? "" : undefined}
                data-on={focus === id ? "" : undefined}
                onClick={() => onFocus(focus === id ? undefined : id)}
              >
                <span className="bx-st-n">{played ? row.rank : ""}</span>
                <span className="bx-st-who">
                  {c?.kind === "player" ? (
                    <Flag country={c.country} keep />
                  ) : (
                    <Disc side={sideOf(atlas, id)} size={24} />
                  )}
                  <Go to={{ kind: c?.kind ?? "team", id }}>
                    <b>{who}</b>
                  </Go>
                  {c?.kind === "player" && c.title && wide ? <i>{c.title}</i> : null}
                </span>
                <span className="bx-st-pts bx-num">
                  {team ? `${row.wins}–${row.losses}` : formatPoints(row.points)}
                </span>
                <span className="bx-st-sub bx-st-wide bx-num">
                  {team
                    ? `${formatPoints(row.gamesFor)}–${formatPoints(row.gamesAgainst)}`
                    : counted(row)
                      ? `+${row.wins} =${row.draws} −${row.losses}`
                      : ""}
                </span>
                <span className="bx-st-strip">
                  {Array.from({ length: cells }, (_, i) => (
                    <Cell
                      key={i}
                      result={strip[i]?.result}
                      unseen={strip[i]?.unseen}
                      who={who}
                      board={board}
                    />
                  ))}
                </span>
                <span className="bx-st-to" data-k={fate?.state === "out" ? "out" : undefined}>
                  {fate?.state === "won"
                    ? "Winner"
                    : each && fate?.state === "through"
                      ? fate.to
                      : (fate?.place ??
                        (played && leadsAt?.(row.rank)[0] ? (
                          <span className="bx-se-chip" data-k="go">
                            {leadsAt(row.rank)[0]!.label}
                          </span>
                        ) : (
                          ""
                        )))}
                  {sifted || fate?.state === "won" ? <FateMark fate={fate} /> : null}
                </span>
              </div>
            );
          })}
          {long ? <ShowAll open={all} onChange={setAll} count={table.rows.length} /> : null}
        </div>
      )}
    </div>
  );
}

/**
 * A competition between teams of players, as the organiser keeps it: the teams by match points,
 * then game points, with how each match went. A team is pressed to see its players, board by
 * board, with what each has scored.
 */
export function TeamTable({ tournament, board }: { tournament: Tournament; board: Board }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [open, setOpen] = useState<string>();
  const teams = tournament.teams ?? [];
  if (!teams.length) return null;
  const { atlas } = board;
  const wide = width >= 560;
  const rounds = Math.max(...teams.map((t) => t.matches.length));
  // On a phone the strip goes under the team's name, and has the width of the row.
  const cells = Math.max(
    1,
    Math.min(rounds, wide ? 11 : width ? Math.floor((width - 52) / CELL) : 7),
  );
  // A match won counts the most a match can count, whatever the organiser makes that.
  const most = Math.max(0, ...teams.flatMap((t) => t.matches.map((m) => m.matchPoints)));
  const scores = new Map((tournament.standings ?? []).map((s) => [s.competitorId, s]));
  return (
    <div className="bx-st-wrap" ref={frame}>
      <div
        className="bx-st"
        data-team=""
        data-narrow={wide ? undefined : ""}
        style={{ "--cells": cells, "--cell": `${CELL}px` } as CSSProperties}
      >
        <div className="bx-st-head">
          <span />
          <span />
          <span>MP</span>
          <span className="bx-st-wide">Games</span>
          <span className="bx-st-strip">{cells < rounds ? "Latest" : ""}</span>
          <span />
        </div>
        {teams.map((team) => {
          const shown = open === team.name;
          return (
            <Fragment key={team.name}>
              <div
                className="bx-st-row"
                data-on={shown ? "" : undefined}
                aria-expanded={shown}
                onClick={() => setOpen(shown ? undefined : team.name)}
              >
                <span className="bx-st-n">{team.rank}</span>
                <span className="bx-st-who">
                  <b>{team.name}</b>
                </span>
                <span className="bx-st-pts bx-num">{formatPoints(team.matchPoints)}</span>
                <span className="bx-st-sub bx-st-wide bx-num">{formatPoints(team.gamePoints)}</span>
                <span className="bx-st-strip">
                  {Array.from({ length: cells }, (_, i) => {
                    const m = team.matches.slice(-cells)[i];
                    if (!m)
                      return (
                        <span key={i} className="bx-st-cell">
                          <i data-k="next" />
                        </span>
                      );
                    const k = m.matchPoints >= most ? "W" : m.matchPoints > 0 ? "D" : "L";
                    const words = `${team.name} ${k === "W" ? "beat" : k === "D" ? "drew with" : "lost to"} ${m.opponent}, ${formatPoints(m.gamePoints)} game points`;
                    return (
                      <span key={i} className="bx-st-cell" title={words} aria-label={words}>
                        <i data-k={k} />
                      </span>
                    );
                  })}
                </span>
                <span className="bx-st-to" />
              </div>
              {shown
                ? team.playerIds.map((id) => {
                    const c = atlas.player(id);
                    const line = scores.get(id);
                    return (
                      <div key={id} className="bx-st-row" data-sub="">
                        <span className="bx-st-n" />
                        <span className="bx-st-who">
                          <Flag country={c?.country} keep />
                          <Go to={{ kind: "player", id }}>
                            <b>{plainName(atlas, id)}</b>
                          </Go>
                          {c?.title && wide ? <i>{c.title}</i> : null}
                        </span>
                        <span className="bx-st-pts bx-num">
                          {line ? formatPoints(line.score) : ""}
                        </span>
                        <span className="bx-st-sub bx-st-wide bx-num">
                          {line ? `of ${line.played}` : ""}
                        </span>
                        <span className="bx-st-strip" />
                        <span className="bx-st-to" />
                      </div>
                    );
                  })
                : null}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
