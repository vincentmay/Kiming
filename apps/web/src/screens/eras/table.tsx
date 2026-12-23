import { type ReactNode, useMemo } from "react";
import type { DisciplineId } from "@bearing/domain";
import type { RatingsEras } from "@bearing/domain/ratings-history";
import { isRated } from "~/data/ratings";
import { useArchived } from "~/data/world/archive";
import { Go } from "~/parts/go";
import { Mark, nameOfPlace } from "~/parts/ratings/places";
import { WaitingList } from "~/ui/waiting";
import type { Board } from "~/view/board";
import { rankedGames } from "~/view/ranking/systems";

/**
 * A game's history: who led Kiming's rating in each year, and who stayed at #1 the longest. Both
 * are counted in months, which anybody can read and one year can be compared with another by;
 * points never, since a rating's level drifts with who plays. One game at a time: there is no
 * greatest across games.
 */

export const DAY = 24 * 60 * 60 * 1000;

const NONE: string[] = [];

const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const monthOf = (day: number) => MONTH.format(day * DAY);

const span = (from: number, to: number) =>
  from === to ? monthOf(from) : `${monthOf(from)} – ${monthOf(to)}`;

/** The games with eras: those Kiming rates, in the order of the rankings. */
export function eraGames(board: Board): DisciplineId[] {
  return rankedGames(board.atlas).filter((g) => isRated(g));
}

function Team({
  board,
  team,
  name,
  rank,
  lead,
  thin,
  children,
  value,
}: {
  board: Board;
  team: string;
  name: string;
  rank: number;
  /** In place of the number: the year. */
  lead?: string;
  /** From the first year of the game's results, when few teams were known. */
  thin: boolean;
  children: ReactNode;
  value: ReactNode;
}) {
  const known = !!board.atlas.competitor(team);
  const body = (
    <>
      <span className="bx-rr-n">{lead ?? rank}</span>
      <Mark place={{ id: team, name, rank, value: 0 }} board={board} size={30} />
      <span className="bx-rr-who">
        <b>
          <span>{name || "Unknown team"}</span>
        </b>
        {children || thin ? (
          <small>
            {children}
            {thin ? (
              <em
                className="bx-er-thin"
                title="From the first year of results, when few matches are known"
              >
                Few results then
              </em>
            ) : null}
          </small>
        ) : null}
      </span>
      <span className="bx-rr-v">{value}</span>
    </>
  );
  return known ? (
    <Go to={{ kind: "team", id: team }} className="bx-rr-row">
      {body}
    </Go>
  ) : (
    <div className="bx-rr-row">{body}</div>
  );
}

function Section({
  title,
  sub,
  years,
  children,
}: {
  title: string;
  /** What the figure is, under the heading. */
  sub: string;
  /** Led by years instead of numbers, which take more room. */
  years?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="bx-er-part">
      <h2 className="bx-h2">{title}</h2>
      <p className="bx-er-sub">{sub}</p>
      <div className="bx-panel bx-rr" data-years={years ? "" : undefined}>
        {children}
      </div>
    </section>
  );
}

export function Eras({ eras, board: own }: { eras: RatingsEras; board: Board }) {
  // Teams of years ago the screens have not read: looked up as the tables look them up.
  const ids = useMemo(() => Object.keys(eras.names), [eras]);
  const archived = useArchived(own.atlas, NONE, ids);
  const board = useMemo(() => ({ ...own, atlas: archived.atlas }), [own, archived.atlas]);
  const name = (t: string) =>
    nameOfPlace(board, { id: t, name: eras.names[t] ?? "", rank: 0, value: 0 });
  return (
    <div className="bx-er-grid" data-one={eras.years?.length ? undefined : ""}>
      <div hidden={!eras.years?.length}>
        {eras.years?.length ? (
          <Section title="#1 by year" sub="Who led for most of each year" years>
            {eras.years.map(([year, team, months, of, level]) => (
              <Team
                key={year}
                board={board}
                team={team}
                name={name(team)}
                rank={1}
                lead={String(year)}
                thin={Date.UTC(year, 11, 31) / DAY < eras.thin}
                value={
                  <>
                    {months}
                    <small>of {of} months</small>
                  </>
                }
              >
                {level ? `Level with ${level.map(name).join(" and ")}` : null}
              </Team>
            ))}
          </Section>
        ) : null}
      </div>
      <div className="bx-er-side">
        <Section
          title="Longest at #1"
          sub={`Each team's longest run of months at the top, up to ${monthOf(eras.to)}`}
        >
          {eras.runs.map(([team, from, to, months]) => (
            <Team
              key={team}
              board={board}
              team={team}
              name={name(team)}
              // Runs of the same length share their place.
              rank={eras.runs.findIndex((r) => r[3] === months) + 1}
              thin={to < eras.thin}
              value={
                <>
                  {months}
                  <small>{months === 1 ? "month" : "months"}</small>
                </>
              }
            >
              {span(from, to)}
            </Team>
          ))}
        </Section>
      </div>
    </div>
  );
}

/** The room the eras will take while they are on their way, so that nothing jumps. */
export function ErasWaiting() {
  return (
    <div className="bx-er-grid" aria-busy="true" aria-label="Loading the history">
      <section className="bx-er-part">
        <h2 className="bx-h2">#1 by year</h2>
        <WaitingList count={9} />
      </section>
      <div className="bx-er-side">
        <section className="bx-er-part">
          <h2 className="bx-h2">Longest at #1</h2>
          <WaitingList count={6} />
        </section>
      </div>
    </div>
  );
}
