import { useLocation, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, useRef } from "react";
import type { Pool } from "@bearing/domain";
import { useFold } from "~/ui/kept";
import { Segmented } from "~/ui/segmented";
import { ShowAll } from "~/ui/show-all";
import { useWidth } from "~/ui/width";
import type { Board } from "~/view/board";
import { CrossTable } from "./cross-table";
import { boardsMissing, rowsOf, stripsOf, stripSize } from "./read";
import { type Columns, Row } from "./row";

const NO_FATES: Pool["fates"] = {};

/**
 * How the results are laid out, kept in the address (`view=versus`) as the stage is: a reload and
 * a shared link show the same.
 */
function useLayout() {
  const navigate = useNavigate();
  const view = useLocation({
    select: (l) => ((l.search as { view?: string }).view === "versus" ? "versus" : "rounds"),
  });
  const setView = (next: "rounds" | "versus") =>
    void navigate({
      to: ".",
      search: ((was: Record<string, unknown>) => ({
        ...was,
        view: next === "versus" ? "versus" : undefined,
      })) as never,
      replace: true,
      resetScroll: false,
    });
  return [view, setView] as const;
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
  const [all, setAll] = useFold(pool.key);
  const [view, setView] = useLayout();
  const { table, tournament } = pool;
  if (!table) return null;
  const { atlas } = board;
  // Scores kept hidden: a table of points would tell them, and one without them would lie.
  if (atlas.matchesOf(tournament.id).some((m) => m.veiled && m.status !== "scheduled"))
    return (
      <div className="bx-st-wrap" ref={frame}>
        <p className="bx-st-hidden">
          The standings are hidden with the scores. Settings turns Hide scores off.
        </p>
      </div>
    );

  const team = table.by === "wins";
  // Places worked out from some of the boards are nobody's: who is out or through goes with them.
  const partial = boardsMissing(pool);
  const fates = partial ? NO_FATES : pool.fates;
  const through = table.rows.filter((r) => fates[r.competitorId]?.state === "through");
  // Where everyone goes on to the same place it is said once; where places differ, row by row.
  const each = new Set(through.map((r) => fates[r.competitorId]?.to)).size > 1;
  const played = table.rows.some((r) => r.played > 0);
  const { wide, cell, cells } = stripSize(width, table.rounds, each);
  const columns: Columns = {
    board,
    team,
    wide,
    cells,
    played,
    placed: played && !partial,
    sifted: through.length > 0 && through.length < table.rows.length,
    each,
  };
  const stripOf = stripsOf(pool, table, cells);
  const { rows, long } = rowsOf(
    table,
    partial,
    all,
    (id) => id === focus || atlas.followsCompetitor(id),
  );
  const versus =
    !team && table.kind === "round-robin" && table.times === 1 && table.rows.length <= 14;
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
          <CrossTable stage={pool.stage} tournament={tournament} board={board} order={table.rows} />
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
            <span className="bx-st-wide">
              {team ? atlas.discipline(tournament.discipline).unit.many : "W–D–L"}
            </span>
            <span className="bx-st-strip">
              {cells < table.rounds ? `Last ${cells}` : "Round by round"}
            </span>
            <span className="bx-st-to">{each ? "Goes on to" : ""}</span>
          </div>
          {/* On a phone the results stand under each name, without a column to head. */}
          {!wide && cells > 0 && cells < table.rounds ? (
            <p className="bx-st-last">{`Under each name its last ${cells} results`}</p>
          ) : null}
          {rows.map(({ row, index }, at) => (
            <Row
              key={row.competitorId}
              row={row}
              columns={columns}
              strip={stripOf(row)}
              fate={fates[row.competitorId]}
              group={table.groups?.[row.competitorId]}
              gap={at > 0 && rows[at - 1]!.index !== index - 1}
              on={focus === row.competitorId}
              onFocus={onFocus}
            />
          ))}
          {partial ? (
            <p className="bx-st-part">
              {`Only some boards are broadcast. The ${rows.length} players listed had every game shown.`}
              {tournament.links?.standings ? (
                <>
                  {" Everyone is in the "}
                  <a href={tournament.links.standings} target="_blank" rel="noreferrer">
                    official standings
                  </a>
                  .
                </>
              ) : null}
            </p>
          ) : null}
          {long ? <ShowAll open={all} onChange={setAll} count={table.rows.length} /> : null}
        </div>
      )}
    </div>
  );
}
