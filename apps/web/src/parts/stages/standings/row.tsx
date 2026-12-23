import { useContext } from "react";
import { formatPoints, type Pool, type TableRow } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import type { Board } from "~/view/board";
import { plainName, sideOf } from "~/view/side";
import { FateMark } from "../fate-mark";
import { LeadsOfPlace } from "../leads";
import { Cell } from "./cell";
import type { Slot } from "./read";

/** What the rows of one table have in common. */
export interface Columns {
  board: Board;
  /** Counted in wins, as teams are; else in points. */
  team: boolean;
  /** Room for the columns that a phone leaves out. */
  wide: boolean;
  /** How many results the strip shows. */
  cells: number;
  /** Something has been played. */
  played: boolean;
  /** The places are said: something has been played, and nobody's games are missing. */
  placed: boolean;
  /** Some are through and some are not, so that each row says which it is. */
  sifted: boolean;
  /** Not everyone goes on to the same place, so that each row says where to. */
  each: boolean;
}

/** Whether what the table counts of a row are games all on hand: an organiser's points over
    games some of which were not broadcast are not so many won, drawn and lost. */
const counted = (row: TableRow) => row.wins + row.draws + row.losses >= row.played;

/**
 * One place in the standings. The name is a way to its page; pressed anywhere else, the row is
 * followed.
 */
export function Row({
  row,
  columns: { board, team, wide, cells, played, placed, sifted, each },
  strip,
  fate,
  group,
  gap,
  on,
  onFocus,
}: {
  row: TableRow;
  columns: Columns;
  strip: Slot[];
  fate: Pool["fates"][string] | undefined;
  /** The group it came from, where the table tells. */
  group: string | undefined;
  /** Rows before it are not shown. */
  gap: boolean;
  on: boolean;
  onFocus: (id: string | undefined) => void;
}) {
  const { atlas } = board;
  // What each place leads to, where the event is a step of a season.
  const leadsAt = useContext(LeadsOfPlace);
  const id = row.competitorId;
  const c = atlas.competitor(id);
  const who = plainName(atlas, id);
  return (
    <div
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
      data-on={on ? "" : undefined}
      // The name is a way to its page; pressed anywhere else, the row is followed.
      onClick={(e) => {
        if (!(e.target as Element).closest("a")) onFocus(on ? undefined : id);
      }}
    >
      <span className="bx-st-n">{placed ? row.rank : ""}</span>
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
        {group ? <i>{group}</i> : null}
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
          <Cell key={i} slot={strip[i]} who={who} board={board} points={!team} />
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
}
