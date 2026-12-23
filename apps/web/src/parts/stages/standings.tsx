import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, useContext, useRef } from "react";
import { formatPoints, type Pool, type TableResult, type TableRow } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { FateMark } from "~/screens/event/way";
import { useFold } from "~/ui/kept";
import { Ping } from "~/ui/ping";
import { Segmented } from "~/ui/segmented";
import { ShowAll } from "~/ui/show-all";
import { useWidth } from "~/ui/width";
import type { Board } from "~/view/board";
import { plainName, sideOf } from "~/view/side";
import { CrossTable } from "./cross-table";
import { LeadsOfPlace } from "./leads";

/** How many rows of a long table are shown before the rest is asked for. */
const TOP = 12;

/** The width one result takes in a row's strip. */
export const CELL = 22;

/** A game's result as chess writes it. */
const FIGURE: Partial<Record<TableResult["result"], string>> = { W: "1", D: "½", L: "0" };

const NO_FATES: Pool["fates"] = {};

/** How many games of a row are on record. */
const gamesOf = (row: TableRow) => row.results.filter((x) => x.result !== "next").length;

/**
 * Whether games are missing in a Swiss, as in an open of which only the top boards are broadcast:
 * points added up from those are nobody's standing. Of such an event only those are listed whose
 * every game is known, and no places are given. One game fewer is a bye or a game not played, as
 * every Swiss has them.
 */
export function boardsMissing(pool: Pool): boolean {
  const { table, stage, tournament } = pool;
  if (tournament.discipline !== "chess" || table?.kind !== "swiss" || table.by === "wins")
    return false;
  const rounds = new Set(stage.rounds.flatMap((r) => r.matchIds));
  if (stage.rounds.length < table.rounds) return false;
  if (table.rows.some((r) => r.results.some((x) => !rounds.has(x.matchId)))) return false;
  const most = Math.max(0, ...table.rows.map(gamesOf));
  return table.rows.filter((r) => gamesOf(r) >= most - 1).length < table.rows.length * 0.8;
}

/** One result in a row's strip: a dot that says won, drawn or lost, and leads to the match. */
function Cell({
  result,
  who,
  board,
  unseen,
  points = false,
}: {
  /** Counted in points: a result is its figure, not a dot. */
  points?: boolean;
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
      {result.result === "live" ? (
        <Ping />
      ) : points && FIGURE[result.result] ? (
        // Black and white dots beside a chess player would read as the colours they had.
        <b data-k={result.result}>{FIGURE[result.result]}</b>
      ) : (
        <i data-k={result.result} />
      )}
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
  const [all, setAll] = useFold(pool.key);
  // How the results are laid out is kept in the address (`view=versus`), as the stage is: a
  // reload and a shared link show the same.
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
  // What each place leads to, where the event is a step of a season.
  const leadsAt = useContext(LeadsOfPlace);
  const table = pool.table;
  if (!table) return null;
  const { atlas } = board;
  const team = table.by === "wins";
  const unit = atlas.discipline(pool.tournament.discipline).unit.many;
  // Places worked out from some of the boards are nobody's: who is out or through goes with them.
  const fates = boardsMissing(pool) ? NO_FATES : pool.fates;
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

  // A Swiss of an open, of whose boards only the top ones are broadcast: each result stands in
  // its own round, and a round played whose game the source did not carry is marked so, rather
  // than the next result moving up into its place.
  const slot = new Map(
    pool.stage.rounds.flatMap((round, i) => round.matchIds.map((id) => [id, i] as const)),
  );
  const byRound =
    !team &&
    pool.stage.rounds.length >= table.rounds &&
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
  const partial = boardsMissing(pool);
  const most = Math.max(0, ...table.rows.map(gamesOf));
  const complete = table.rows.filter((row) => gamesOf(row) >= most);

  const long = !partial && table.rows.length > TOP + 4;
  const shown = (row: TableRow, index: number) =>
    !long ||
    all ||
    index < TOP ||
    row.competitorId === focus ||
    atlas.followsCompetitor(row.competitorId);
  const rows = (partial ? complete : table.rows)
    .map((row, index) => ({ row, index }))
    .filter((x) => shown(x.row, x.index));
  const played = table.rows.some((r) => r.played > 0);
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

  // Scores kept hidden: a table of points would tell them, and one without them would lie.
  if (atlas.matchesOf(pool.tournament.id).some((m) => m.veiled && m.status !== "scheduled"))
    return (
      <div className="bx-st-wrap" ref={frame}>
        <p className="bx-st-hidden">
          The standings are hidden with the scores. Settings turns Hide scores off.
        </p>
      </div>
    );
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
          <CrossTable
            stage={pool.stage}
            tournament={pool.tournament}
            board={board}
            order={table.rows}
          />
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
            <span className="bx-st-wide">{team ? unit : "W–D–L"}</span>
            <span className="bx-st-strip">
              {cells < table.rounds ? `Last ${cells}` : "Round by round"}
            </span>
            <span className="bx-st-to">{each ? "Goes on to" : ""}</span>
          </div>
          {/* On a phone the results stand under each name, without a column to head. */}
          {!wide && cells > 0 && cells < table.rounds ? (
            <p className="bx-st-last">{`Under each name its last ${cells} results`}</p>
          ) : null}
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
                // The name is a way to its page; pressed anywhere else, the row is followed.
                onClick={(e) => {
                  if (!(e.target as Element).closest("a")) onFocus(focus === id ? undefined : id);
                }}
              >
                <span className="bx-st-n">{played && !partial ? row.rank : ""}</span>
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
                  {table.groups?.[id] ? <i>{table.groups[id]}</i> : null}
                </span>
                <span className="bx-st-pts bx-num">
                  {team ? `${row.wins}–${row.losses}` : formatPoints(row.points)}
                </span>
                <span className="bx-st-sub bx-st-wide bx-num">
                  {team
                    ? `${formatPoints(row.gamesFor)}–${formatPoints(row.gamesAgainst)}`
                    : counted(row)
                      ? `${row.wins}–${row.draws}–${row.losses}`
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
                      points={!team}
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
          {partial ? (
            <p className="bx-st-part">
              {`Only some boards are broadcast. The ${rows.length} players listed had every game shown.`}
              {pool.tournament.links?.standings ? (
                <>
                  {" Everyone is in the "}
                  <a href={pool.tournament.links.standings} target="_blank" rel="noreferrer">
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
