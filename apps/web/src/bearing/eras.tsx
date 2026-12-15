import "./pages-event.css";
import "./pages-rank.css";
import "./eras.css";
import type { DisciplineId } from "@bearing/domain";
import { chanceOf } from "@bearing/domain/predict";
import type { Rated } from "@bearing/domain/rating";
import type { RatingsEras } from "@bearing/domain/ratings-history";
import { Link } from "@tanstack/react-router";
import { type CSSProperties, type ReactNode, useMemo } from "react";
import { useEras } from "../lib/rating-history";
import { FIRST, isRated, useTopRatings } from "../lib/ratings";
import { useArchived } from "../lib/world";
import { type Board, useBoard } from "./board";
import { Mark, nameOfPlace } from "./charts";
import { Back, Go } from "./links";
import { CardSky } from "./sky";
import { rankedGames } from "./systems";
import { GameIcon, Problem, TopCard } from "./ui";

/**
 * A game's eras (RATINGS-V2.md §7.5): its most dominant years, its longest reigns at #1 and its
 * widest leads over #2, from the history as known now. Every figure is a chance to win a map,
 * which a year can be compared with another by; points never, since a rating's level drifts
 * with who plays. One game at a time: there is no greatest across games.
 */

const DAY = 24 * 60 * 60 * 1000;
const NONE: string[] = [];
const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const monthOf = (day: number) => MONTH.format(day * DAY);
const span = (from: number, to: number) =>
  from === to ? monthOf(from) : `${monthOf(from)} – ${monthOf(to)}`;
const pct = (permille: number) => `${(permille / 10).toFixed(1)}%`;

/** The games with eras: those Kiming rates, in the order of the rankings. */
function eraGames(board: Board): DisciplineId[] {
  return rankedGames(board.atlas).filter((g) => isRated(g));
}

function Team({
  board,
  team,
  name,
  rank,
  thin,
  children,
  value,
}: {
  board: Board;
  team: string;
  name: string;
  rank: number;
  /** From the first year of the game's results, when few teams were known. */
  thin: boolean;
  children: ReactNode;
  value: ReactNode;
}) {
  const known = !!board.atlas.competitor(team);
  const body = (
    <>
      <span className="bx-rr-n">{rank}</span>
      <Mark place={{ id: team, name, rank, value: 0 }} board={board} size={30} />
      <span className="bx-rr-who">
        <b>
          <span>{name || "Unknown team"}</span>
        </b>
        <small>
          {children}
          {thin ? <em className="bx-er-thin">Early data</em> : null}
        </small>
      </span>
      <span className="bx-rr-v">{value}</span>
    </>
  );
  return known ? (
    <Go to={{ kind: "team", id: team }} className="bx-rr-row" data-thin={thin || undefined}>
      {body}
    </Go>
  ) : (
    <div className="bx-rr-row" data-thin={thin || undefined}>
      {body}
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="bx-er-part">
      <h2 className="bx-h2">
        {title}
        <small>{sub}</small>
      </h2>
      <div className="bx-panel bx-rr">{children}</div>
    </section>
  );
}

function Eras({ eras, board: own }: { eras: RatingsEras; board: Board }) {
  // Teams of years ago the screens have not read: looked up as the tables look them up.
  const ids = useMemo(() => Object.keys(eras.names), [eras]);
  const archived = useArchived(own.atlas, NONE, ids);
  const board = useMemo(() => ({ ...own, atlas: archived.atlas }), [own, archived.atlas]);
  const name = (t: string) =>
    nameOfPlace(board, { id: t, name: eras.names[t] ?? "", rank: 0, value: 0 });
  const top = eras.spans[0]?.[3] ?? 1000;
  return (
    <div className="bx-er-grid">
      <Section title="Best years" sub="Chance per map against the rest of the top 10">
        {eras.spans.map(([team, from, to, d, months], i) => (
          <Team
            key={team}
            board={board}
            team={team}
            name={name(team)}
            rank={i + 1}
            thin={from < eras.thin}
            value={
              <>
                {pct(d)}
                <i
                  className="bx-er-bar"
                  style={
                    {
                      "--fill": `${(Math.max(0, d - 500) / Math.max(1, top - 500)) * 100}%`,
                    } as CSSProperties
                  }
                  aria-hidden
                />
              </>
            }
          >
            {span(from, to)}
            {months < 12 ? <span className="bx-er-of">{months} of 12 in the top 10</span> : null}
          </Team>
        ))}
      </Section>
      <div className="bx-er-side">
        <Section title="Longest at #1" sub="Month-ends in a row">
          {eras.runs.map(([team, from, to, months], i) => (
            <Team
              key={team}
              board={board}
              team={team}
              name={name(team)}
              rank={i + 1}
              thin={from < eras.thin}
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
        <Section title="Widest leads" sub="Chance per map against #2">
          {eras.leads.map(([team, over, day, , chance], i) => (
            <Team
              key={team}
              board={board}
              team={team}
              name={name(team)}
              rank={i + 1}
              thin={day < eras.thin}
              value={pct(chance)}
            >
              {monthOf(day)}
              <span className="bx-er-of">over {name(over) || "an unknown team"}</span>
            </Team>
          ))}
        </Section>
      </div>
    </div>
  );
}

/** The room the eras will take while they are on their way, so that nothing jumps. */
function ErasWaiting() {
  return (
    <div className="bx-er-grid" aria-busy="true" aria-label="Loading the eras">
      <section className="bx-er-part">
        <h2 className="bx-h2">Best years</h2>
        <div className="bx-panel bx-er-wait" style={{ "--rows": 15 } as CSSProperties} />
      </section>
      <div className="bx-er-side">
        <section className="bx-er-part">
          <h2 className="bx-h2">Longest at #1</h2>
          <div className="bx-panel bx-er-wait" style={{ "--rows": 6 } as CSSProperties} />
        </section>
        <section className="bx-er-part">
          <h2 className="bx-h2">Widest leads</h2>
          <div className="bx-panel bx-er-wait" style={{ "--rows": 6 } as CSSProperties} />
        </section>
      </div>
    </div>
  );
}

export function ErasPage({ discipline }: { discipline: string }) {
  const board = useBoard();
  const { atlas } = board;
  const games = eraGames(board);
  const game = games.find((g) => g === discipline);
  const { eras, loading } = useEras(game);
  if (!game) {
    return (
      <>
        <Back />
        <Problem title="There are no eras for this game.">
          Kiming works out eras only for the games it rates itself.
        </Problem>
      </>
    );
  }
  const d = atlas.discipline(game);
  const years =
    eras && eras.to > eras.from
      ? `${new Date(eras.from * DAY).getUTCFullYear()} to ${new Date(eras.to * DAY).getUTCFullYear()}`
      : null;
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>Eras</h1>
              <p>
                {d.name}
                {years ? <span className="bx-er-years">{years}</span> : null}
              </p>
            </div>
          </div>
        </div>
      </TopCard>
      {games.length > 1 ? (
        <nav className="bx-picks bx-games bx-rx-games" aria-label="Game">
          {games.map((g) => (
            <Link
              key={g}
              to="/eras/$discipline"
              params={{ discipline: g }}
              replace
              aria-current={g === game ? "page" : undefined}
            >
              <GameIcon game={g} size={16} />
              {atlas.discipline(g).short}
            </Link>
          ))}
        </nav>
      ) : null}
      {eras ? (
        <Eras eras={eras} board={board} />
      ) : loading ? (
        <ErasWaiting />
      ) : (
        <Problem title="The eras are not ready yet.">
          They are worked out once a month from every result Kiming holds.
        </Problem>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// The top two of every game, on the Rankings tab

/** One game's #1 against its #2: the chance per map, never their points side by side. */
function TopTwoRow({ game, board: own }: { game: DisciplineId; board: Board }) {
  const listed = useTopRatings(game, FIRST);
  // The first two with a number: a greyed team, idle for a while, is listed but not placed.
  const top = useMemo(() => listed?.filter((r) => !r.idle), [listed]);
  // The two teams' marks and names as the tables show them: Kiming rates teams the screens
  // have not read, which are looked up as the tables look them up (`useSystems`).
  const ids = useMemo(() => top?.slice(0, 2).map((r) => r.team) ?? NONE, [top]);
  const archived = useArchived(own.atlas, NONE, ids);
  const board = useMemo(() => ({ ...own, atlas: archived.atlas }), [own, archived.atlas]);
  const d = board.atlas.discipline(game);
  if (top && top.length < 2) return null;
  const [a, b] = (top ?? []) as [Rated | undefined, Rated | undefined];
  const map = a && b ? chanceOf(a, b, 1, board.now).map : undefined;
  const label = (r: Rated) =>
    nameOfPlace(board, { id: r.team, name: r.name, rank: 0, value: 0 }) || "Unknown team";
  return (
    <Link
      to="/rankings"
      search={{ game }}
      className="bx-tt-row"
      aria-busy={map === undefined || undefined}
      aria-label={
        a && b && map !== undefined
          ? `${d.name}: ${label(a)} against ${label(b)}, ${Math.round(map * 100)}% per map`
          : d.name
      }
    >
      <span className="bx-tt-game">
        <GameIcon game={game} size={16} />
        {d.short}
      </span>
      {a && b && map !== undefined ? (
        <>
          <span className="bx-tt-side">
            <Mark place={{ id: a.team, name: a.name, rank: 1, value: 0 }} board={board} size={24} />
            <b>{label(a)}</b>
          </span>
          <span className="bx-tt-p" style={{ "--p": `${map * 100}%` } as CSSProperties}>
            <b>{Math.round(map * 100)}%</b>
            <i aria-hidden />
          </span>
          <span className="bx-tt-side" data-second>
            <b>{label(b)}</b>
            <Mark place={{ id: b.team, name: b.name, rank: 2, value: 0 }} board={board} size={24} />
          </span>
        </>
      ) : (
        <span className="bx-tt-wait" />
      )}
    </Link>
  );
}

/** Every rated game's #1 against its #2, as a chance per map. */
export function TopTwo({ board }: { board: Board }) {
  const games = eraGames(board);
  if (games.length < 2) return null;
  return (
    <section className="bx-rx-game bx-tt">
      <h2 className="bx-h2">
        How close the top is
        <small>#1 against #2, per map</small>
      </h2>
      <div className="bx-panel">
        {games.map((g) => (
          <TopTwoRow key={g} game={g} board={board} />
        ))}
      </div>
    </section>
  );
}
