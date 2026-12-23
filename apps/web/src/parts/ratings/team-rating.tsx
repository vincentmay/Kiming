import { ArrowRight, ChevronRight, UserRoundX } from "lucide-react";
import { useMemo } from "react";
import type { Rated } from "@bearing/domain/rating";
import {
  type HistoryPoint,
  type RecentSeries,
  useRecentSeries,
  useTeamRatingHistory,
} from "~/data/rating-history";
import { groupName, isStrength, useLeagueNames } from "~/data/ratings";
import { Go } from "~/parts/go";
import type { Board } from "~/view/board";
import { AboutRatings } from "./about";
import { RatingChart } from "./chart";
import { TableMark } from "./marks";

/** Where the team went, as a chip that leads there: its core's new team, or its new id. */
export function MovedTag({
  kind,
  to,
}: {
  kind: "left" | "into";
  to: { team: string; name: string };
}) {
  return (
    <Go to={{ kind: "team", id: to.team }} className="bx-rt" data-k={kind}>
      {kind === "left" ? <UserRoundX size={12} aria-hidden /> : null}
      <span>{kind === "left" ? "Roster left" : "Now"}</span>
      {kind === "left" ? <ArrowRight size={12} aria-label="to" /> : null}
      <b>{to.name || "another team"}</b>
      <ChevronRight size={12} aria-hidden />
    </Go>
  );
}

/**
 * A team's Kiming rating on its page (RATINGS-V2.md §7.4, §9.3, §11.4): the rating now with how
 * far it may be off, its whole
 * history as it was shown then, and what happened against what the rating said: the last ten
 * series and the season. Only once the store keeps Kiming's strengths.
 */
export function KimingRating({
  team,
  rating,
  coming = false,
  board,
}: {
  team: string;
  rating: Rated | undefined;
  /** The rating is still on its way: its place is held, so that nothing under it moves. */
  coming?: boolean;
  board: Board;
}) {
  const game = rating?.game;
  const history = useTeamRatingHistory(game, team);
  const recent = useRecentSeries(game, team);
  const names = useLeagueNames(game ?? "");
  // The chart ends on the rating shown today.
  const points = useMemo((): HistoryPoint[] => {
    const list = history.points;
    if (
      !rating ||
      (list.length && list.at(-1)!.at >= rating.lastPlayed && list.at(-1)!.at >= board.now)
    )
      return list;
    return [
      ...list,
      {
        at: Math.max(board.now, list.at(-1)?.at ?? 0),
        rating: rating.rating,
        deviation: rating.deviation,
        ...(rating.smoother !== undefined && { smoother: Math.round(rating.smoother) }),
        ...(rating.elo !== undefined && { elo: Math.round(rating.elo) }),
      },
    ];
  }, [history.points, rating, board.now]);
  // The highest of the year from the very points the chart draws, so that the two agree.
  const year = String(new Date(board.now).getUTCFullYear());
  const high = points
    .filter((p) => new Date(p.at).getUTCFullYear() === Number(year))
    .reduce<HistoryPoint | undefined>((x, p) => (!x || p.rating > x.rating ? p : x), undefined);
  // A line that begins within the year knows nothing of the months before it, and says so.
  const since = points[0] && new Date(points[0].at).getUTCFullYear() === Number(year);
  if (!rating && coming)
    return (
      <section className="bx-kr" aria-busy>
        <h2 className="bx-h2">Kiming rating</h2>
        <div className="bx-panel bx-kr-in" data-wait="" />
      </section>
    );
  if (!rating || !isStrength(rating)) return null;
  // Until every year is here: a part of the line has another highest and another first day.
  const waiting = history.loading;
  return (
    <section className="bx-kr">
      <h2 className="bx-h2">
        <span className="bx-rr-h">
          Kiming rating
          <AboutRatings game={game} on="team" open={!rating.rank} rebuilt={!!rating.rebuilt} />
        </span>
        {rating.league && !rating.league.startsWith("tier:") ? (
          <small>Plays in {groupName(rating.league, names.get(rating.league))}</small>
        ) : null}
      </h2>
      <div className="bx-panel bx-kr-in" data-wait={waiting ? "" : undefined}>
        <TableMark rating={rating} board={board} />
        {!waiting && points.length > 1 ? (
          // The chart leads with the rating itself, and with any earlier day's when pointed at.
          <RatingChart points={points} now={board.now} />
        ) : (
          <>
            <div className="bx-kr-now">
              <b>{rating.rating}</b>
              <small aria-label={`give or take ${rating.deviation}`}>±{rating.deviation}</small>
            </div>
            {waiting ? (
              <div className="bx-rc-wait" aria-label="Loading the rating's history" />
            ) : null}
          </>
        )}
        <Against
          recent={recent}
          // The year's highest is of the whole line, and is not said before that is here.
          high={waiting ? undefined : high}
          since={since ? points[0]!.at : undefined}
          board={board}
        />
      </div>
    </section>
  );
}

/**
 * How the last ten series went against what the rating said before each (RATINGS-V2.md §7.2):
 * won and lost, and beside it the won and lost it expected. Then the year's highest. The
 * season's own record stands at the top of the page.
 */
function Against({
  recent,
  high,
  since,
  board,
}: {
  recent: RecentSeries[];
  high: HistoryPoint | undefined;
  /** Where the line begins only within the year: its first day. */
  since: number | undefined;
  board: Board;
}) {
  const day = (t: number) =>
    board.times.date(new Date(t).toISOString()).replace(/^[^\s\d]+,?\s+/, "");
  const record = (won: number, of: number) => `${Math.round(won)}–${of - Math.round(won)}`;
  const rows = [
    ...(recent.length
      ? [
          {
            label: `Last ${recent.length} series`,
            value: record(
              recent.reduce((n, s) => n + s.won, 0),
              recent.length,
            ),
            note: `expected ${record(
              recent.reduce((n, s) => n + s.p, 0),
              recent.length,
            )}`,
          },
        ]
      : []),
    ...(high
      ? [
          {
            label: since
              ? `Highest since ${day(since)}`
              : `Highest in ${new Date(high.at).getUTCFullYear()}`,
            value: String(high.rating),
            // The day it reads today is no day to name.
            note: board.now - high.at < 86_400_000 ? "now" : day(high.at),
          },
        ]
      : []),
  ];
  if (!rows.length) return null;
  return (
    <dl className="bx-kr-rows">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd>
            <b>{r.value}</b>
            <small>{r.note}</small>
          </dd>
        </div>
      ))}
    </dl>
  );
}
