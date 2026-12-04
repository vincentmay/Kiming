import "./pages-rank.css";
import { type ChessList, chessActive, chessCutoff, chessLastOf } from "@bearing/domain/predict";
import type { Rated } from "@bearing/domain/rating";
import { ArrowRight, ChevronRight, Moon, Repeat2, UserRoundX } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { usePlayerHistory } from "../lib/history";
import {
  type HistoryPoint,
  type RecentSeries,
  type TeamPeak,
  useRecentSeries,
  useSampleSeason,
  useTeamRatingHistory,
} from "../lib/rating-history";
import {
  type SeasonRating,
  groupName,
  isRated,
  isStrength,
  useLeagueNames,
  useLeagueView,
  useRatings,
  useSeasonRating,
} from "../lib/ratings";
import { AboutRatings } from "./about-ratings";
import type { Board } from "./board";
import { Go } from "./links";
import { RatingChart } from "./rating-chart";

const YEAR_FMT = (at: number) => new Date(at).getUTCFullYear();

/** A peak's year: "2018", or "2018–19" for a year that spans two. */
function peakYear(peak: TeamPeak): string {
  const a = YEAR_FMT(peak.from);
  const b = YEAR_FMT(peak.to);
  return a === b ? String(a) : `${a}–${String(b).slice(2)}`;
}

/**
 * What Kiming's table says of a team beyond its number (RATINGS-V2.md §11.3), as a chip: its state
 * in colour and a word or two. `rebuilt`: it kept only a minority of its line-up, within its 10
 * series since. `idle`: listed greyed, with the day it last played. `left`: its roster core plays
 * for another team, which the chip leads to; `into`: its id carries on as another (a rename).
 */
export function TableMark({ rating, board }: { rating: Rated; board: Board }) {
  if (rating.into) return <MovedTag kind="into" to={rating.into} />;
  if (rating.left) return <MovedTag kind="left" to={rating.left} />;
  if (rating.idle)
    return (
      <span className="bx-rt" data-k="idle">
        <Moon size={12} aria-hidden />
        Last played {board.times.date(rating.lastPlayed)}
      </span>
    );
  if (rating.rebuilt) return <RosterTag kind="rebuilt" />;
  return null;
}

/** A rebuilt roster's chip, in a table's row as on a team's page. */
export function RosterTag({ kind }: { kind: "rebuilt" }) {
  return (
    <span className="bx-rt" data-k={kind}>
      <Repeat2 size={12} aria-hidden />
      Rebuilt roster
    </span>
  );
}

/** FIDE's lists, in the words a page uses for their time controls. */
const CHESS_LISTS: readonly { list: ChessList; word: string }[] = [
  { list: "standard", word: "classical" },
  { list: "rapid", word: "rapid" },
  { list: "blitz", word: "blitz" },
];

const MONTH = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * RATINGS-V2.md §8.7: the time controls a chess player has not played in for a year, by their
 * games on record, each with the month of their last game in it. They are off that FIDE list;
 * the rating stays. A time control with no game on record at all says nothing.
 */
export function ChessIdle({ pid }: { pid: string }) {
  const history = usePlayerHistory(pid);
  const [now] = useState(Date.now);
  if (history.state !== "ready" || !history.games) return null;
  const last = chessLastOf(history.games);
  const cutoff = chessCutoff(now, history.through);
  const idle = CHESS_LISTS.filter(({ list }) => last[list] && !chessActive(last[list], cutoff));
  if (!idle.length) return null;
  return (
    <div className="bx-rts">
      {idle.map(({ list, word }) => (
        <span key={list} className="bx-rt" data-k="idle">
          <Moon size={12} aria-hidden />
          Inactive in {word} since {MONTH.format(Date.parse(`${last[list]}T12:00:00Z`))}
        </span>
      ))}
    </div>
  );
}

/** Where the team went, as a chip that leads there: its core's new team, or its new id. */
function MovedTag({ kind, to }: { kind: "left" | "into"; to: { team: string; name: string } }) {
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
 * far it may be off, its peak (the best one-year average, as known now) with the year, its whole
 * history as it was shown then, and what happened against what the rating said: the last ten
 * series and the season. Only once the store keeps Kiming's strengths.
 */
export function KimingRating({
  team,
  rating,
  board,
}: {
  team: string;
  rating: Rated | undefined;
  board: Board;
}) {
  const game = rating?.game;
  const history = useTeamRatingHistory(game, team);
  const stored = useSeasonRating(team);
  const sample = useSampleSeason(game, team);
  const season = stored ?? sample;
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
  if (!rating || !isStrength(rating)) return null;
  const waiting = history.loading && history.points.length === 0;
  return (
    <section className="bx-kr">
      <h2 className="bx-h2">
        <span className="bx-rr-h">
          Kiming rating
          <AboutRatings game={game} />
        </span>
        {rating.league ? (
          <small>Measured against {groupName(rating.league, names.get(rating.league))}</small>
        ) : null}
      </h2>
      <div className="bx-panel bx-kr-in">
        <div className="bx-kr-head">
          <div className="bx-kr-now">
            <b>{rating.rating}</b>
            <small aria-label={`give or take ${rating.deviation}`}>±{rating.deviation}</small>
          </div>
          <dl className="bx-kr-figs">
            {rating.rank ? (
              <div>
                <dt>Place</dt>
                <dd>#{rating.rank}</dd>
              </div>
            ) : null}
            {history.peak ? (
              <div>
                <dt>Peak</dt>
                <dd>
                  {Math.round(history.peak.rating)} <small>{peakYear(history.peak)}</small>
                </dd>
              </div>
            ) : waiting ? (
              <div aria-hidden>
                <dt>Peak</dt>
                <dd className="bx-kr-wait" />
              </div>
            ) : null}
          </dl>
        </div>
        <TableMark rating={rating} board={board} />
        {waiting ? (
          <div className="bx-rc-wait" aria-label="Loading the rating's history" />
        ) : points.length > 1 ? (
          <RatingChart points={points} peak={history.peak} now={board.now} />
        ) : null}
        {recent.length ? <LastSeries list={recent} board={board} /> : null}
        {season ? <Season season={season} board={board} /> : null}
      </div>
    </section>
  );
}

/**
 * The last ten series against what the rating said before each (RATINGS-V2.md §7.2): each as a
 * mark, a win filled, a loss hollow, its chance as the mark's height; won against expected,
 * with the stretch luck alone gives.
 */
function LastSeries({ list, board }: { list: RecentSeries[]; board: Board }) {
  const { atlas } = board;
  const won = list.reduce((n, s) => n + s.won, 0);
  const expected = list.reduce((n, s) => n + s.p, 0);
  const noise = Math.sqrt(list.reduce((n, s) => n + s.p * (1 - s.p), 0));
  const surplus = won - expected;
  const state = surplus > 2 * noise ? "over" : surplus < -2 * noise ? "under" : undefined;
  const wins = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return (
    <div className="bx-kr-season">
      <h3>Last {list.length} series</h3>
      <ol className="bx-kr-last" aria-label="Oldest first">
        {list.map((s) => {
          const who = atlas.competitor(s.opponent)?.name ?? "";
          const result = s.won === 1 ? "won" : s.won === 0 ? "lost" : "drew";
          return (
            <li
              key={`${s.at}|${s.opponent}`}
              data-won={s.won === 1 ? "" : undefined}
              data-draw={s.won === 0.5 ? "" : undefined}
              title={`${result}${who ? ` against ${who}` : ""}, ${Math.round(s.p * 100)}% expected`}
            >
              <i style={{ height: `${Math.max(12, s.p * 100)}%` }} />
            </li>
          );
        })}
      </ol>
      <dl>
        <div>
          <dt>Won</dt>
          <dd data-state={state}>
            {wins(won)} of {list.length}
          </dd>
        </div>
        <div>
          <dt>Expected</dt>
          <dd>
            {expected.toFixed(1)} <small>±{noise.toFixed(1)}</small>
          </dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * The season against what the team's strength said before each series (RATINGS.md §9.3): wins
 * on a track as long as the series played, the wins expected with the stretch luck alone gives
 * (two either way) as a band, the opponents' average strength and the peak. A surplus beyond
 * that stretch is named; within it, it is not.
 */
function Season({ season, board }: { season: SeasonRating; board: Board }) {
  const { played, won, expected, noise } = season;
  const at = (v: number) => `${Math.min(100, Math.max(0, (v / played) * 100))}%`;
  const surplus = won - expected;
  const state = surplus > 2 * noise ? "over" : surplus < -2 * noise ? "under" : undefined;
  const wins = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return (
    <div className="bx-kr-season">
      <h3>
        {season.season}
        <small>to {board.times.date(season.through)}</small>
      </h3>
      <div className="bx-kr-track" aria-hidden>
        <i
          style={{
            left: at(expected - 2 * noise),
            width: `calc(${at(expected + 2 * noise)} - ${at(expected - 2 * noise)})`,
          }}
        />
        <em style={{ left: at(expected) }} />
        <b style={{ left: at(won) }} />
      </div>
      <dl>
        <div>
          <dt>Won</dt>
          <dd data-state={state}>
            {wins(won)} of {played}
          </dd>
        </div>
        <div>
          <dt>Expected</dt>
          <dd>
            {expected.toFixed(1)} <small>±{noise.toFixed(1)}</small>
          </dd>
        </div>
        <div>
          <dt>Opponents</dt>
          <dd>{Math.round(season.schedule)}</dd>
        </div>
        {season.peak ? (
          <div>
            <dt>Peak</dt>
            <dd>
              {season.peak.rating} <small>{board.times.date(season.peak.at)}</small>
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

/** How many of a field's strongest make its strength. */
const FIELD_BEST = 8;

/**
 * How strong an event's field is in Kiming's strengths: the average of its best eight rated
 * entrants, and the group whose middle it is nearest to ("about Tier A"). Handed to `render`
 * as a title and a line under it, so that the event's page draws it as its other facts. Nothing
 * until the store keeps strengths and groups, or where fewer than four entrants are rated.
 */
export function FieldStrength({
  ids,
  game,
  render,
}: {
  ids: string[];
  game: string;
  render: (title: string, sub: string) => ReactNode;
}) {
  const ratings = useRatings(ids);
  const groups = useLeagueView(game)?.groups;
  if (!isRated(game) || !groups?.length) return null;
  const best = [...ratings.values()]
    .filter(isStrength)
    .map((r) => r.rating)
    .sort((x, y) => y - x)
    .slice(0, FIELD_BEST);
  if (best.length < 4) return null;
  const mean = Math.round(best.reduce((a, b) => a + b, 0) / best.length);
  const near = groups.reduce((x, y) =>
    Math.abs(y.rating - mean) < Math.abs(x.rating - mean) ? y : x,
  );
  return render(
    `Field strength ${mean}`,
    `Best ${best.length} · about ${groupName(near.key, near.name)} level`,
  );
}
