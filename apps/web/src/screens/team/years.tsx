import type { Team } from "@bearing/domain";
import { ChevronDown } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { reachWords, useRecord, useYear } from "~/data/results";
import { useFold } from "~/parts/rows/match-row";
import type { Board } from "~/view/board";
import { Go } from "~/parts/links";
import { type SideView, sideOf, standIn } from "~/view/side";
import { More } from "~/parts/roster/roster";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { Meta } from "~/ui/facts";

/** One earlier series of a team, from its side: as the team's page lists it. */
export interface PastSeries {
  id: string;
  at: string;
  event: string;
  opponentId: string;
  opponent: string;
  image?: string;
  score: number[];
  won?: boolean;
}

/**
 * One earlier series on a team's page: the other side (a link where Kiming has its page), when
 * and at which event, and how it ended; with the scores hidden, how it ended is not said.
 */
export function PastRow({
  p,
  board,
  hide,
  dated = false,
}: {
  p: PastSeries;
  board: Board;
  hide: boolean;
  /** The year is said around the row already (a year's list): the day alone. */
  dated?: boolean;
}) {
  const { atlas, now, times } = board;
  const year = String(new Date(now).getFullYear());
  // In a year's own list the day is enough, and short: "Dec 17", without the weekday.
  const when = dated
    ? times.date(p.at).replace(/^[^\s\d]+,?\s+/, "")
    : p.at.startsWith(year)
      ? times.date(p.at)
      : `${times.date(p.at)} ${p.at.slice(0, 4)}`;
  const known = atlas.team(p.opponentId);
  const body = (
    <>
      <Disc
        size={30}
        side={
          known
            ? sideOf(atlas, known.id)
            : standIn({
                name: p.opponent,
                short: p.opponent.slice(0, 2).toUpperCase(),
                image: p.image,
                person: false,
              })
        }
      />
      <span>
        <b>{p.opponent}</b>
        <Meta facts={[when, p.event]} />
      </span>
      {hide ? (
        <Later size="s" />
      ) : (
        <span className="bx-pp-out" data-w={p.won === true ? "1" : p.won === false ? "0" : ""}>
          <b>
            {p.score[0]}–{p.score[1]}
          </b>
          <small>
            {p.won === true
              ? "Won"
              : p.won === false
                ? "Lost"
                : p.score[0] === p.score[1]
                  ? "Drawn"
                  : ""}
          </small>
        </span>
      )}
    </>
  );
  return known ? (
    <Go to={{ kind: "team", id: known.id }} className="bx-pp-li">
      {body}
    </Go>
  ) : (
    <div className="bx-pp-li">{body}</div>
  );
}

/** Years shown before "All". */
const SHOWN = 6;

/**
 * A team's record year by year, as far back as Kiming has its game's series (`results.record`):
 * each year its series won and lost, and its share won as a bar in the team's colour. A year
 * opens to its series, read only then (`results.year`). Under it, from when Kiming has them and,
 * while the backfill is still reading, which years are still coming. With the team's scores
 * hidden, only how many series each year had.
 */
export function YearByYear({
  team,
  side,
  board,
  hide,
}: {
  team: Team;
  side: SideView;
  board: Board;
  hide: boolean;
}) {
  const record = useRecord(team.id);
  const [all, setAll] = useFold("yearByYear");
  const [open, setOpen] = useState<number | null>(null);
  const years = record?.years ?? [];
  // A single year is what the page above already says: the record earns its place with two.
  if (years.length < 2) return null;
  const shown = all ? years : years.slice(0, SHOWN);
  const words = reachWords(record?.first, record?.reach, `${team.name}'s`);
  return (
    <>
      <h2 className="bx-h2">
        Year by year
        {years.length > SHOWN ? (
          <More open={all} count={years.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-yr" style={{ "--yc": side.color } as CSSProperties}>
        {shown.map((y) => {
          const decided = y.won + y.lost;
          const share = decided ? y.won / decided : 0;
          const isOpen = open === y.year;
          return (
            <section key={y.year} className="bx-yr-y" data-open={isOpen ? "" : undefined}>
              <button
                type="button"
                className="bx-yr-head"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : y.year)}
              >
                <b>{y.year}</b>
                {hide ? (
                  <span className="bx-yr-n">{y.played} series</span>
                ) : (
                  <>
                    <span className="bx-yr-bar" aria-hidden>
                      <i style={{ width: `${Math.round(share * 1000) / 10}%` }} />
                    </span>
                    <span className="bx-yr-wl">
                      <b>
                        {y.won}–{y.lost}
                        {y.drawn ? `–${y.drawn}` : ""}
                      </b>
                      <small>{decided ? `${Math.round(share * 100)}%` : ""}</small>
                    </span>
                  </>
                )}
                <ChevronDown size={16} aria-hidden className="bx-yr-chev" />
              </button>
              {isOpen ? (
                <YearSeries team={team.id} year={y.year} board={board} hide={hide} />
              ) : null}
            </section>
          );
        })}
      </div>
      {words ? <p className="bx-yr-note">{words}</p> : null}
    </>
  );
}

/** The series of one opened year, the latest first. */
function YearSeries({
  team,
  year,
  board,
  hide,
}: {
  team: string;
  year: number;
  board: Board;
  hide: boolean;
}) {
  const list = useYear(team, year, true);
  if (!list)
    return (
      <div className="bx-yr-list bx-past" aria-busy>
        <div className="bx-yr-wait" />
        <div className="bx-yr-wait" />
        <div className="bx-yr-wait" />
      </div>
    );
  return (
    <div className="bx-yr-list bx-past">
      {list.map((p) => (
        <PastRow key={p.id} p={p} board={board} hide={hide} dated />
      ))}
    </div>
  );
}
