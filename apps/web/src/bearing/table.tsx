import { type Pool, type TableResult, type TableRow, formatPoints } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { type CSSProperties, useRef, useState } from "react";
import type { Board } from "./board";
import { Go } from "./links";
import { plainName, sideOf } from "./model";
import { CrossTable } from "./stages";
import { useWidth } from "./swiss";
import { Disc, Flag, Ping, Segmented } from "./ui";

/** How many rows of a long table are shown before the rest is asked for. */
const TOP = 12;

/** One result in a row's strip: a dot that says won, drawn or lost, and leads to the match. */
function Cell({
  result,
  who,
  board,
}: {
  result: TableResult | undefined;
  who: string;
  board: Board;
}) {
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
            : `${who} against ${other}, to come`;
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: result.matchId }}
      className="bx-st-cell"
      title={words}
      aria-label={words}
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
 * meets everyone once, the same results can be read head to head instead.
 */
export function StandingsTable({ pool, board }: { pool: Pool; board: Board }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [all, setAll] = useState(false);
  const [view, setView] = useState<"rounds" | "versus">("rounds");
  const table = pool.table;
  if (!table) return null;
  const { atlas } = board;
  const team = table.by === "wins";
  const unit = atlas.discipline(pool.tournament.discipline).unit.many;
  // Where there is no room for every result, the strip holds the latest few.
  const wide = width >= 520;
  const room = Math.max(5, Math.floor((width - 330) / 22));
  const cells = Math.min(table.rounds, wide ? room : 5);
  const fates = pool.fates;
  const through = table.rows.filter((r) => fates[r.competitorId]?.state === "through");
  const places = new Set(through.map((r) => fates[r.competitorId]?.to));
  // Where everyone goes on to the same place it is said once; where places differ, row by row.
  const sifted = through.length > 0 && through.length < table.rows.length;
  const each = through.length > 0 && places.size > 1;
  const versus =
    !team && table.kind === "round-robin" && table.times === 1 && table.rows.length <= 14;

  const long = table.rows.length > TOP + 4;
  const shown = (row: TableRow, index: number) =>
    !long || all || index < TOP || atlas.followsCompetitor(row.competitorId);
  const rows = table.rows
    .map((row, index) => ({ row, index }))
    .filter((x) => shown(x.row, x.index));
  const played = table.rows.some((r) => r.played > 0);

  return (
    <div className="bx-st-wrap" ref={frame}>
      {versus || (sifted && !each) ? (
        <div className="bx-st-top">
          <span>
            {sifted && !each
              ? `${through.length} ${through.length === 1 ? "goes" : "go"} through${[...places][0] ? ` to ${[...places][0]}` : ""}`
              : ""}
          </span>
          {versus ? (
            <Segmented
              label="How the results are laid out"
              value={view}
              onChange={setView}
              options={[
                { value: "rounds", label: "By round" },
                { value: "versus", label: "Head to head" },
              ]}
            />
          ) : null}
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
          style={{ "--cells": cells } as CSSProperties}
        >
          <div className="bx-st-head">
            <span />
            <span />
            <span>{team ? "W–L" : "Pts"}</span>
            <span className="bx-st-wide">{team ? unit : "W D L"}</span>
            <span className="bx-st-strip">{cells < table.rounds ? "Latest" : ""}</span>
            <span />
          </div>
          {rows.map(({ row, index }, at) => {
            const id = row.competitorId;
            const fate = fates[id];
            const c = atlas.competitor(id);
            const who = plainName(atlas, id);
            const gap = at > 0 && rows[at - 1]!.index !== index - 1;
            const results = row.results.slice(-cells);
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
              >
                <span className="bx-st-n">{played ? row.rank : ""}</span>
                <Go to={{ kind: c?.kind ?? "team", id }} className="bx-st-who">
                  {c?.kind === "player" ? (
                    <Flag country={c.country} keep />
                  ) : (
                    <Disc side={sideOf(atlas, id)} size={24} />
                  )}
                  <b>{who}</b>
                  {c?.kind === "player" && c.title ? <i>{c.title}</i> : null}
                  {c?.kind === "player" && c.rating && wide ? (
                    <small>{c.rating.value}</small>
                  ) : null}
                </Go>
                <span className="bx-st-pts bx-num">
                  {team ? `${row.wins}–${row.losses}` : formatPoints(row.points)}
                </span>
                <span className="bx-st-sub bx-st-wide bx-num">
                  {team
                    ? `${formatPoints(row.gamesFor)}–${formatPoints(row.gamesAgainst)}`
                    : `${row.wins} ${row.draws} ${row.losses}`}
                </span>
                <span className="bx-st-strip">
                  {Array.from({ length: cells }, (_, i) => (
                    <Cell key={i} result={results[i]} who={who} board={board} />
                  ))}
                </span>
                <span className="bx-st-to">
                  {fate?.state === "won"
                    ? "Winner"
                    : each && fate?.state === "through"
                      ? fate.to
                      : (fate?.place ?? "")}
                </span>
              </div>
            );
          })}
          {long ? (
            <button type="button" className="bx-st-more" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${table.rows.length}`}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
