import "./pages-event.css";
import type { Ranking } from "@bearing/domain";
import type { Rated } from "@bearing/domain/rating";
import { Link } from "@tanstack/react-router";
import { Star } from "lucide-react";
import { type CSSProperties, useMemo, useState } from "react";
import { isRated, useTopRatings } from "../lib/ratings";
import { useArchived } from "../lib/world";
import { type Board, useBoard } from "./board";
import { Back, Go } from "./links";
import { plainName, sideOf } from "./model";
import { CardSky } from "./sky";
import { Disc, Problem, Segmented, TopCard, Waiting } from "./ui";

/** A ranking's name with its day written the way every day in Bearing is. */
export function rankingTitle(ranking: Ranking, board: Board): string {
  return ranking.title.replace(/\d{4}-\d{2}-\d{2}$/, (day) => {
    const at = `${day}T12:00:00Z`;
    return `${board.times.date(at)} ${day.slice(0, 4)}`;
  });
}

/** What Kiming's own table is called wherever it is offered. */
export const KIMING_RATING = "Kiming rating";

/** Kiming's ratings as a ranking, so that they are drawn as every ranking is. */
export function asRanking(game: string, rated: Rated[]): Ranking {
  return {
    discipline: game as Ranking["discipline"],
    title: KIMING_RATING,
    entries: rated.map((r) => ({
      competitorId: r.team,
      points: r.rating,
      change: 0,
      rank: r.rank,
      name: r.name,
    })),
  };
}

type Entry = Ranking["entries"][number];

/** A place's points, or its rating, which is a figure and is written as one. */
function amount(entry: Entry, rated: boolean): string {
  return rated ? String(entry.points) : entry.points.toLocaleString("en");
}

/** Places gained or lost since the last time: up in the accent, down quietly. */
function Move({ change }: { change: number }) {
  if (!change) return <span className="bx-mv" />;
  return (
    <span
      className="bx-mv"
      data-up={change > 0 ? "" : undefined}
      aria-label={change > 0 ? `up ${change}` : `down ${-change}`}
    >
      {change > 0 ? `▲ ${change}` : `▼ ${-change}`}
    </span>
  );
}

/** Who holds a place: their mark, or a plain disc for someone Kiming does not know. */
function Who({ entry, board, size }: { entry: Entry; board: Board; size: number }) {
  const known = entry.competitorId ? board.atlas.competitor(entry.competitorId) : undefined;
  return known ? (
    <Disc side={sideOf(board.atlas, known.id)} size={size} />
  ) : (
    <span className="bx-disc bx-disc-plain" style={{ "--s": `${size}px` } as CSSProperties} />
  );
}

/** The places of a ranking, as many as asked for: the number, who, places gained, points. */
export function RankingRows({
  ranking,
  board,
  limit,
  from = 0,
  rated = false,
}: {
  ranking: Ranking;
  board: Board;
  limit?: number;
  /** Leave out the places before this one: they are shown another way. */
  from?: number;
  /** The figures are ratings, not points. */
  rated?: boolean;
}) {
  const { atlas } = board;
  return (
    <div className="bx-panel bx-rkl">
      {ranking.entries.slice(from, limit).map((e, at) => {
        const i = at + from;
        const known = e.competitorId ? atlas.competitor(e.competitorId) : undefined;
        const body = (
          <>
            <span className="bx-rkl-n">{e.rank ?? i + 1}</span>
            <Who entry={e} board={board} size={30} />
            <b>{known ? plainName(atlas, known.id) : e.name}</b>
            <Move change={e.change} />
            <span className="bx-rkl-pts">{amount(e, rated)}</span>
          </>
        );
        const key = e.competitorId || e.name || i;
        return known ? (
          <Go key={key} to={{ kind: known.kind, id: known.id }} className="bx-rkl-row">
            {body}
          </Go>
        ) : (
          <div key={key} className="bx-rkl-row">
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** One of the first three: the place as a large figure, who, their points and their movement. */
function Podium({
  entry,
  place,
  board,
  rated,
}: {
  entry: Entry;
  place: number;
  board: Board;
  rated: boolean;
}) {
  const { atlas } = board;
  const known = entry.competitorId ? atlas.competitor(entry.competitorId) : undefined;
  const body = (
    <>
      <span className="bx-pc-n">{entry.rank ?? place}</span>
      <span className="bx-pc-w">
        <Who entry={entry} board={board} size={36} />
        <b>{known ? plainName(atlas, known.id) : entry.name}</b>
        {known && atlas.followsCompetitor(known.id) ? (
          <Star size={16} className="bx-starred" aria-label="You follow this" />
        ) : null}
      </span>
      <span className="bx-pc-p">
        {rated ? `Rating ${amount(entry, true)}` : `${amount(entry, false)} points`}
        <Move change={entry.change} />
      </span>
    </>
  );
  return known ? (
    <Go to={{ kind: known.kind, id: known.id }} className="bx-pc" data-n={place}>
      {body}
    </Go>
  ) : (
    <div className="bx-pc" data-n={place}>
      {body}
    </div>
  );
}

const NONE: string[] = [];

/**
 * A game's whole ranking, as far down as the source is kept. A game whose makers publish a
 * ranking shows theirs, with Kiming's own rating beside it; a game without one shows Kiming's.
 */
export function RankingPage({ discipline, by }: { discipline: string; by?: "kiming" }) {
  const own = useBoard();
  const top = useTopRatings(discipline);
  const kiming = useMemo(
    () => (top?.length ? asRanking(discipline, top) : undefined),
    [discipline, top],
  );
  // Kiming rates teams the screens have not read: their pages are looked up by name.
  const ids = useMemo(() => kiming?.entries.map((e) => e.competitorId) ?? NONE, [kiming]);
  const archived = useArchived(own.atlas, NONE, ids);
  const board = { ...own, atlas: archived.atlas };
  const { atlas } = board;
  const [view, setView] = useState<"source" | "kiming">(by ?? "source");
  const source = atlas.world.rankings.find((r) => r.discipline === discipline && r.entries.length);
  const ranking = source && (view === "source" || !kiming) ? source : kiming;
  if (!ranking) {
    if (isRated(discipline) && top === undefined) return <Waiting inner at="ranking" />;
    return (
      <>
        <Back />
        <Problem title="There is no ranking for this game.">
          Kiming has a ranking only where the game's own makers publish one, or where it has enough
          results to rate the teams itself.
        </Problem>
      </>
    );
  }
  const rated = ranking === kiming;
  const d = atlas.discipline(ranking.discipline);
  const who = d.competitor === "team" ? "teams" : "players";
  // Every game with a ranking of either kind, in the order the games are listed.
  const all = atlas.world.disciplines.flatMap((g) => {
    const theirs = atlas.world.rankings.find((r) => r.discipline === g.id && r.entries.length);
    if (theirs) return [{ id: g.id, name: theirs.title.replace(/\s*\d{4}-\d{2}-\d{2}$/, "") }];
    return isRated(g.id) ? [{ id: g.id, name: KIMING_RATING }] : [];
  });
  const top3 = ranking.entries.slice(0, 3);
  const mine = ranking.entries
    .map((e, i) => ({ e, place: e.rank ?? i + 1 }))
    .filter(({ e }) => e.competitorId && atlas.followsCompetitor(e.competitorId));
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>World ranking</h1>
              <p>
                {d.name} · {rated ? KIMING_RATING : rankingTitle(ranking, board)}
              </p>
            </div>
          </div>
          {all.length ? (
            <nav className="bx-picks bx-e-picks" aria-label="Rankings">
              <Link to="/rankings">
                <small>Every game</small>
                All rankings
              </Link>
              {all.map((r) => (
                <Link
                  key={r.id}
                  to="/ranking/$discipline"
                  params={{ discipline: r.id }}
                  replace
                  aria-current={r.id === ranking.discipline ? "page" : undefined}
                >
                  <small>{r.name}</small>
                  {atlas.discipline(r.id).name}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </TopCard>
      <div className="bx-e-cols">
        <div>
          {source && kiming ? (
            <div className="bx-rk-seg">
              <Segmented
                label="Which ranking"
                value={rated ? "kiming" : "source"}
                onChange={setView}
                options={[
                  { value: "source", label: source.title.replace(/\s*\d{4}-\d{2}-\d{2}$/, "") },
                  { value: "kiming", label: KIMING_RATING },
                ]}
              />
            </div>
          ) : null}
          <h2 className="bx-h2">The top three</h2>
          <div className="bx-pod">
            {top3.map((e, i) => (
              <Podium
                key={e.competitorId || e.name || i}
                entry={e}
                place={i + 1}
                board={board}
                rated={rated}
              />
            ))}
          </div>
          {ranking.entries.length > 3 ? (
            <>
              <h2 className="bx-h2">
                4 to {ranking.entries.length}
                <small>
                  of {ranking.entries.length} {who}
                </small>
              </h2>
              <RankingRows ranking={ranking} board={board} from={3} rated={rated} />
            </>
          ) : null}
        </div>
        <div>
          {mine.length ? (
            <>
              <h2 className="bx-h2">Yours</h2>
              <div className="bx-panel">
                {mine.map(({ e, place }) => (
                  <Go
                    key={e.competitorId}
                    to={{
                      kind: atlas.competitor(e.competitorId)?.kind ?? "team",
                      id: e.competitorId,
                    }}
                    className="bx-e-lgo"
                  >
                    <div className="bx-e-li">
                      <Who entry={e} board={board} size={30} />
                      <div>
                        <b>{plainName(atlas, e.competitorId)}</b>
                        <span>
                          {rated ? `Rating ${amount(e, true)}` : `${amount(e, false)} points`}
                          {e.change > 0
                            ? ` · up ${e.change}`
                            : e.change < 0
                              ? ` · down ${-e.change}`
                              : ""}
                        </span>
                      </div>
                      <em>#{place}</em>
                    </div>
                  </Go>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
