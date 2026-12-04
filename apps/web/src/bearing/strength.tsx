import "./pages-rank.css";
import {
  type ChessList,
  type StrengthPoint,
  chessActive,
  chessCutoff,
  chessLastOf,
} from "@bearing/domain/predict";
import type { Rated } from "@bearing/domain/rating";
import { ArrowRight, ChevronRight, Moon, Repeat2, UserRoundX } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { usePlayerHistory } from "../lib/history";
import {
  type SeasonRating,
  groupName,
  isRated,
  isStrength,
  useLeagueNames,
  useLeagueView,
  useRatings,
  useSeasonRating,
  useStrengthHistory,
} from "../lib/ratings";
import { AboutRatings } from "./about-ratings";
import type { Board } from "./board";
import { Go } from "./links";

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
 * A team's Kiming rating on its page (RATINGS.md §9): the strength now with how far it may be
 * off, the last half year week by week with that stretch as a band, and the season against
 * what its strength said. Only once the store keeps Kiming's strengths and their history; the
 * figure on the top card stands alone until then.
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
  const history = useStrengthHistory(team, board.now);
  const season = useSeasonRating(team);
  const names = useLeagueNames(rating?.game ?? "");
  if (!rating || !isStrength(rating) || (history.length < 2 && !season)) return null;
  return (
    <section className="bx-kr">
      <h2 className="bx-h2">
        <span className="bx-rr-h">
          Kiming rating
          <AboutRatings />
        </span>
        {rating.league ? (
          <small>Measured against {groupName(rating.league, names.get(rating.league))}</small>
        ) : null}
      </h2>
      <div className="bx-panel bx-kr-in">
        <div className="bx-kr-now">
          <b>{rating.rating}</b>
          <small aria-label={`give or take ${rating.deviation}`}>±{rating.deviation}</small>
          {rating.rank ? <span>#{rating.rank}</span> : null}
        </div>
        <TableMark rating={rating} board={board} />
        {history.length > 1 ? <Weeks points={history} board={board} /> : null}
        {season ? <Season season={season} board={board} /> : null}
      </div>
    </section>
  );
}

/** Half a year of a strength: the line, and the stretch it may be off as a band around it. */
function Weeks({ points, board }: { points: StrengthPoint[]; board: Board }) {
  const clip = useId();
  const w = 320;
  const h = 96;
  const lo = Math.min(...points.map((p) => p.rating - p.deviation));
  const hi = Math.max(...points.map((p) => p.rating + p.deviation));
  const pad = Math.max(10, (hi - lo) * 0.08);
  const x = (i: number) => (i / (points.length - 1)) * w;
  const y = (v: number) => h - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * h;
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`).join(" ");
  const band = [
    ...points.map((p, i) => `${x(i).toFixed(1)},${y(p.rating + p.deviation).toFixed(1)}`),
    ...points.map((p, i) => `${x(i).toFixed(1)},${y(p.rating - p.deviation).toFixed(1)}`).reverse(),
  ].join(" ");
  const first = points[0]!;
  const last = points.at(-1)!;
  const change = last.rating - first.rating;
  return (
    <figure className="bx-kr-weeks">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`From ${first.rating} to ${last.rating} over ${points.length} weeks`}
      >
        <clipPath id={clip}>
          <rect width={w} height={h} />
        </clipPath>
        <g clipPath={`url(#${clip})`}>
          <polygon points={band} className="bx-kr-band" />
          <polyline points={line} className="bx-kr-line" />
        </g>
      </svg>
      <figcaption>
        <span>{board.times.date(first.at)}</span>
        <b data-up={change > 0 ? "" : undefined}>
          {change > 0 ? `+${change}` : change < 0 ? `−${-change}` : "±0"}
        </b>
        <span>{board.times.date(last.at)}</span>
      </figcaption>
    </figure>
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
  const word =
    surplus > 2 * noise
      ? "Better than its strength said"
      : surplus < -2 * noise
        ? "Worse than its strength said"
        : undefined;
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
          <dd>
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
      {word ? <p>{word}</p> : null}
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
