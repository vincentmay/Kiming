import { Star } from "lucide-react";
import { type CSSProperties, Fragment, type ReactNode } from "react";
import { Go } from "~/parts/go";
import { Mark, nameOfPlace } from "~/parts/ratings/places";
import { fact, Meta } from "~/ui/facts";
import type { Board } from "~/view/board";
import type { Place, System } from "~/view/ranking/system";
import { capital } from "~/view/words";
import { type Beside, columnsOf } from "./columns";

/**
 * The places of a system as a table, as many as asked for: the number, who, and the system's
 * columns under their headings (`columnsOf`). Teams Kiming lists without a number, as they have
 * not played for a while, stand under the numbered ones, under a line that says why; a short
 * table leaves them out. `full` adds a chess title or a league under a name, how far a rating
 * may be off beside it, and its half year as a line.
 */
export function PlaceRows({
  system,
  board,
  limit,
  full = false,
  about,
  idleDays,
  at,
  also = [],
  beside,
}: {
  system: System;
  board: Board;
  limit?: number;
  full?: boolean;
  /** The (i) that explains the figure, beside its heading. */
  about?: ReactNode;
  /** Days without a series after which the game's teams are listed without a number. */
  idleDays?: number;
  /** The one a link came from: its row is marked. */
  at?: string;
  /** Places further down that are the viewer's own, under the rows of a table not yet opened. */
  also?: Place[];
  beside?: Beside;
}) {
  const { atlas, times } = board;
  const isOut = (p: Place) => !!p.unsure || (!!p.idle && !!p.lastPlayed);
  const placed = system.places.filter((p) => !isOut(p));
  // The surest reason first: a team that plays but is not placed is the one looked for.
  const outs = system.places.filter(isOut).sort((a, b) => Number(!!b.unsure) - Number(!!a.unsure));
  // A closed table still says where the ones are that would stand in it by their rating: a
  // reader looks for them there, and would think them forgotten.
  const last = limit !== undefined ? placed[limit - 1]?.value : undefined;
  const listed = placed.slice(0, limit);
  const top =
    last === undefined
      ? [...listed, ...outs].slice(0, limit)
      : [
          ...listed,
          ...(full ? outs.filter((p) => p.unsure && p.value >= last).slice(0, NEAR) : []),
        ];
  const shown = [...top, ...also.filter((p) => !top.includes(p))];
  const mixed = new Set(shown.map((p) => p.league)).size > 1;
  const columns = columnsOf(system, shown, full, about, board.now, beside);
  const who = shown.some((p) => (p.kind ?? atlas.competitor(p.id)?.kind) === "player")
    ? "Player"
    : "Team";
  const style = {
    "--cols": columns.map((c) => `${c.width}px`).join(" "),
    "--cols-phone": columns
      .filter((c) => !c.wide)
      .map((c) => `${c.phone ?? c.width}px`)
      .join(" "),
  } as CSSProperties;
  return (
    <div className={`bx-panel bx-rr${full ? " bx-rx-t" : ""}`} data-table="" style={style}>
      <div className="bx-rr-row bx-rr-head">
        <span className="bx-rr-n" aria-label="Place">
          #
        </span>
        <span aria-hidden />
        <span>{who}</span>
        {columns.map((c) => (
          <span key={c.key} data-wide={c.wide ? "" : undefined}>
            {c.head}
          </span>
        ))}
      </div>
      {shown.map((p, i) => {
        const known = p.id ? atlas.competitor(p.id) : undefined;
        // One Kiming does not hold here, whose page opens all the same (a chess player in no
        // event at hand).
        const to = known ?? (p.id && p.kind ? { kind: p.kind, id: p.id } : undefined);
        const out = isOut(p);
        // A league says where a team plays, where the table has more than one; a tier is how Kiming sorts
        // events, which no reader of a table asked about. Of the titles only the rarer ones: at
        // the top of chess everyone is a grandmaster.
        const league =
          full && mixed && p.league && !p.league.startsWith("tier:") ? p.leagueName : undefined;
        const sub = full ? [fact.tag(league), p.note === "GM" ? "" : p.note].filter(Boolean) : [];
        const body = (
          <>
            <span className="bx-rr-n">{out ? "–" : p.rank}</span>
            <Mark place={p} board={board} size={30} />
            <span className="bx-rr-who">
              <b>
                <span>{nameOfPlace(board, p)}</span>
                {to && atlas.followsCompetitor(to.id) ? (
                  <Star size={13} className="bx-starred" aria-label="You follow this" />
                ) : null}
              </b>
              {p.gone ? (
                <small>Roster now at {p.gone}</small>
              ) : p.unsure ? (
                <small>
                  {p.rebuilt ? "New line-up" : "Too uncertain"}, ±{p.deviation}
                </small>
              ) : out ? (
                <small>Last played {times.date(p.lastPlayed!)}</small>
              ) : sub.length ? (
                <small>
                  <Meta wrap facts={sub} />
                </small>
              ) : null}
            </span>
            {columns.map((c) => (
              <span key={c.key} className="bx-rr-cell" data-wide={c.wide ? "" : undefined}>
                {c.cell(p)}
              </span>
            ))}
          </>
        );
        const key = p.id || p.name;
        const state = out ? "idle" : undefined;
        const row = to ? (
          <Go
            key={key}
            to={{ kind: to.kind, id: to.id }}
            className="bx-rr-row"
            data-k={state}
            data-at={at && at === p.id ? "" : undefined}
          >
            {body}
          </Go>
        ) : (
          <div key={key} className="bx-rr-row" data-k={state}>
            {body}
          </div>
        );
        if (i === top.length)
          return (
            <Fragment key={key}>
              <div className="bx-rr-rule">
                <span>Further down, yours</span>
              </div>
              {row}
            </Fragment>
          );
        // The first team without a number stands under the line that says why it has none.
        return out && i === listed.length ? (
          <Fragment key={key}>
            <div className="bx-rr-rule">
              <span>
                Not ranked
                <small>{whyOut(shown.filter(isOut), idleDays ?? 90)}</small>
              </span>
            </div>
            {row}
          </Fragment>
        ) : (
          row
        );
      })}
    </div>
  );
}

/** Why the teams under a table have no number, in the words their rows need: "Too uncertain, or … ". */
function whyOut(outs: Place[], days: number): string {
  const why = [
    outs.some((p) => p.unsure && !p.gone) ? "rating too uncertain" : "",
    outs.some((p) => p.gone) ? "roster gone to another team" : "",
    outs.some((p) => p.idle) ? `no series in the last ${days} days` : "",
  ].filter(Boolean);
  const said = why.length > 1 ? `${why.slice(0, -1).join(", ")} or ${why.at(-1)}` : (why[0] ?? "");
  return capital(said);
}

/** And how many without a number, whose rating would put them among those. */
const NEAR = 3;
