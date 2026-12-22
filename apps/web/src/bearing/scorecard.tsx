import "./scorecard.css";
import {
  type BinSummary,
  type Estimate,
  MIN_BIN,
  MIN_CHART,
  MIN_SCORED,
  type Summary,
} from "@bearing/domain/predict";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "../lib/backend";

/**
 * How Kiming's chances have done since they began to be kept (`convex/forecasts.ts`): each
 * chance as it stood when its match began, scored once the result was in (docs/research/
 * RATINGS.md §3.3). Shown in "How this is worked out", under the backtest it continues.
 *
 * Nothing is shown that could mislead: below `MIN_SCORED` matches only how many there are so
 * far, the chart only from `MIN_CHART`, and every figure with its 95% interval.
 */

export type Topic = "teams" | "chess";

export interface Card {
  since: number;
  games: { game: string; summary: Summary }[];
  all: Summary;
}

/** The scorecard, read only while the sheet that shows it is open. */
export function Scorecard({ topic }: { topic: Topic }) {
  const q = useQuery({
    ...convexQuery(api.forecasts.scorecard, { topic }),
    enabled: !!reader,
    retry: false,
  });
  // The sample world plays no real matches, so it keeps no chances; a store without the
  // scorecard yet says nothing rather than something wrong.
  if (!reader || q.isError) return null;
  return <ScorecardView topic={topic} card={q.data} />;
}

const GAMES: Record<string, string> = {
  cs2: "CS2",
  lol: "League",
  "rocket-league": "Rocket League",
  valorant: "Valorant",
  dota2: "Dota 2",
  r6siege: "Siege",
  chess: "Chess",
};

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const pct = (x: number) => `${Math.round(x * 100)}%`;
const plusMinus = (e: Estimate, scale: number, digits: number) =>
  `± ${(e.half * scale).toFixed(digits)}`;

/** The scorecard as drawn, from what the store says (undefined while it is on its way). */
export function ScorecardView({ topic, card }: { topic: Topic; card: Card | undefined }) {
  const chess = topic === "chess";
  const unit = (n: number) => (chess ? (n === 1 ? "game" : "games") : "series");
  const all = card?.all;
  return (
    <section className="bx-sc" aria-labelledby={`bx-sc-${topic}`}>
      <h3 id={`bx-sc-${topic}`}>
        Scored as it happens
        {card?.since ? <span className="bx-sc-since">since {day.format(card.since)}</span> : null}
      </h3>
      <p>
        Every chance shown before a {chess ? "game" : "match"} is kept as it stood when it began,
        never changed after, and scored once the result is in.
      </p>
      {!card || !all ? (
        <div className="bx-sc-box bx-sc-loading" aria-busy="true" />
      ) : all.n < MIN_SCORED ? (
        <Waiting card={card} chess={chess} unit={unit} />
      ) : (
        <>
          <Headline all={all} chess={chess} />
          {chess ? null : <PerGame card={card} />}
          {all.n >= MIN_CHART ? (
            <Calibration all={all} chess={chess} />
          ) : (
            <p className="bx-sc-note">
              A chart of the chances against what happened is drawn from {MIN_CHART} {unit(2)} on.
            </p>
          )}
          <p className="bx-sc-note">
            {all.n.toLocaleString("en-GB")} {unit(all.n)}
            {all.unscored ? `, and ${all.unscored} drawn, which are not scored` : ""}. ± is how far
            luck alone may move a figure.
          </p>
        </>
      )}
    </section>
  );
}

/** Too few so far: how many, and when figures will be given. */
function Waiting({
  card,
  chess,
  unit,
}: {
  card: Card;
  chess: boolean;
  unit: (n: number) => string;
}) {
  const n = card.all.n;
  return (
    <div className="bx-sc-box bx-sc-wait">
      <b>
        {n} <small>of {MIN_SCORED}</small>
      </b>
      <span>
        {n === 0 ? `Nothing settled yet. ` : `${n === 1 ? "One" : n} ${unit(n)} settled so far. `}
        Figures are given from {MIN_SCORED} {unit(2)} on: fewer say more about luck than about the
        chances.
        {chess
          ? null
          : card.games.some((g) => g.summary.n) && (
              <em>
                {" "}
                {card.games
                  .filter((g) => g.summary.n)
                  .map((g) => `${GAMES[g.game]} ${g.summary.n}`)
                  .join(" · ")}
              </em>
            )}
      </span>
    </div>
  );
}

/**
 * How it has gone, in the words of a chance: how often the favourite won, beside how often the
 * chances said it would. A model that is right about its chances has the two alike.
 */
function Headline({ all, chess }: { all: Summary; chess: boolean }) {
  // The mean of a favourite's chance, from the bands it is kept in.
  const n = all.bins.reduce((sum, b) => sum + b.n, 0);
  const said = n ? all.bins.reduce((sum, b) => sum + b.n * b.said, 0) / n : undefined;
  return (
    <div className="bx-sc-tiles">
      <Tile
        label={chess ? "Likeliest result came" : "The favourite won"}
        value={pct(all.accuracy.mean)}
        note={plusMinus(all.accuracy, 100, 0)}
      />
      {/* Chess has three results to a game, so its bands hold more than the likeliest. */}
      {chess ? (
        <Tile
          label="With FIDE's ratings alone"
          value={pct(all.base.accuracy)}
          note="of the same games"
        />
      ) : said !== undefined ? (
        <Tile label="Kiming had said" value={pct(said)} note="on average" />
      ) : null}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bx-sc-tile">
      <small>{label}</small>
      <b>{value}</b>
      <span>{note}</span>
    </div>
  );
}

/** Each team game on a line: how many, and how often the favourite won. */
function PerGame({ card }: { card: Card }) {
  return (
    <table className="bx-sc-games">
      <thead>
        <tr>
          <th scope="col">Game</th>
          <th scope="col">Series</th>
          <th scope="col">Favourite won</th>
        </tr>
      </thead>
      <tbody>
        {card.games.map(({ game, summary: s }) => (
          <tr key={game}>
            <th scope="row">{GAMES[game] ?? game}</th>
            <td>{s.n.toLocaleString("en-GB")}</td>
            {s.n < MIN_SCORED ? (
              <td className="bx-sc-few">Too few yet</td>
            ) : (
              <td>
                {pct(s.accuracy.mean)} <small>{plusMinus(s.accuracy, 100, 0)}</small>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Said against seen: each tenth of the chances said as a dot where what happened stands, with
 * its 95% range, on the line where the two agree. A team game's chances are read from its
 * favourite's side (50% up); chess's from all three of its ends (0% up). A bin of fewer than
 * `MIN_BIN` chances is left out.
 */
function Calibration({ all, chess }: { all: Summary; chess: boolean }) {
  const from = chess ? 0 : 50;
  const bins = all.bins
    .map((b, i) => ({ ...b, i }))
    .filter((b) => b.n >= MIN_BIN && b.said * 100 >= from);
  // Up, the same span, unless a favourite's band won less often than half the time: then the
  // scale reaches down to it rather than cut it off.
  const low = Math.min(from, ...bins.map((b) => Math.floor(b.low * 10) * 10));
  const x = (v: number) => ((v * 100 - from) / (100 - from)) * 100;
  const y = (v: number) => 100 - ((v * 100 - low) / (100 - low)) * 100;
  const ticks = chess ? [0, 50, 100] : [50, 75, 100];
  const yTicks = low < from ? [low, ...ticks] : ticks;
  const [active, setActive] = useState<number | undefined>(undefined);
  const shown = bins.find((b) => b.i === active);
  const read = (b: BinSummary & { i: number }) =>
    `${b.i * 10}–${b.i * 10 + 10}%: said ${pct(b.said)}, happened ${pct(b.seen)} (${pct(b.low)}–${pct(b.high)}) of ${b.n.toLocaleString("en-GB")}`;
  return (
    <figure className="bx-sc-cal">
      <p className="bx-sc-read" aria-live="polite">
        {shown ? read(shown) : "On the line, said and seen agree"}
      </p>
      <svg
        viewBox="-14 -6 124 124"
        role="img"
        aria-label={`Said against seen, ${bins.length} bands: ${bins.map(read).join("; ")}`}
        onPointerLeave={() => setActive(undefined)}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={0} x2={100} y1={y(v / 100)} y2={y(v / 100)} className="bx-sc-grid" />
            <text x={-4} y={y(v / 100) + 2.4} textAnchor="end">
              {v}%
            </text>
          </g>
        ))}
        {ticks.map((v) => (
          <text key={v} x={x(v / 100)} y={112} textAnchor="middle">
            {v}%
          </text>
        ))}
        <line x1={0} y1={y(from / 100)} x2={100} y2={0} className="bx-sc-line" />
        {bins.map((b) => {
          const at = x(b.said);
          return (
            <g
              key={b.i}
              className="bx-sc-bin"
              data-on={active === b.i ? "" : undefined}
              onPointerEnter={() => setActive(b.i)}
              onPointerDown={() => setActive(b.i)}
            >
              <line x1={at} x2={at} y1={y(b.high)} y2={y(b.low)} />
              <circle cx={at} cy={y(b.seen)} r={2.6} />
              {/* A target larger than the dot, for a finger. */}
              <rect x={at - 5} y={-6} width={10} height={112} />
            </g>
          );
        })}
      </svg>
      <figcaption>
        {chess ? "Chance said of each result" : "Favourite's chance said"}, across; how often it
        happened, up. The lines show how far luck alone may move a dot.
      </figcaption>
    </figure>
  );
}
