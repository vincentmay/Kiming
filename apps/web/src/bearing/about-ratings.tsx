import "./about-ratings.css";
import { strengthOptionsFor, teamModelOf } from "@bearing/domain/predict";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { Info, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "../lib/backend";
import { isRated } from "../lib/ratings";
import { Scorecard } from "./scorecard";

/**
 * "How this is worked out": the plain account of Kiming's ratings and chances
 * (docs/research/RATINGS.md §5.3 and §8), behind a small (i) beside what it explains, never as a
 * paragraph on the page. It opens as a sheet from the bottom on a phone and as a card in the
 * middle where there is room; the browser's own modal dialog keeps the focus inside it and
 * closes it on Escape. Under the backtest, how the chances have done since they began to be kept
 * (`scorecard.tsx`), read only while the sheet is open.
 */
export function AboutRatings({
  topic = "teams",
  game,
}: {
  topic?: "teams" | "chess";
  /** The game it is opened from: its own facts close the sheet (RATINGS-V2.md §11.4). */
  game?: string;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const close = () => sheet.current?.close();
  return (
    <>
      <button
        type="button"
        className="bx-about-i"
        aria-label="How this is worked out"
        title="How this is worked out"
        onClick={() => {
          setOpen(true);
          sheet.current?.showModal();
        }}
      >
        <Info size={15} aria-hidden />
      </button>
      <dialog
        ref={sheet}
        className="bx-about"
        aria-labelledby={heading}
        onClose={() => setOpen(false)}
        // A tap on the shade around the sheet closes it, as anywhere else in iOS.
        onClick={(event) => event.target === event.currentTarget && close()}
      >
        <div className="bx-about-in">
          <header>
            <h2 id={heading}>How this is worked out</h2>
            <button type="button" className="bx-about-x" aria-label="Close" onClick={close}>
              <X size={18} aria-hidden />
            </button>
          </header>
          {topic === "chess" ? <Chess /> : <Teams />}
          {open && topic === "teams" && game && isRated(game) ? <GameFacts game={game} /> : null}
          {open ? <Scorecard topic={topic} /> : null}
          <p className="bx-about-own">Kiming's own estimate, not an official ranking.</p>
        </div>
      </dialog>
    </>
  );
}

function Teams() {
  return (
    <>
      <h3>Kiming rating</h3>
      <p>
        Every map of every match Kiming knows of in the last two years counts: CS2, League of
        Legends, Valorant, Dota 2, Rainbow Six Siege and Rocket League, every tier. Each team gets a
        strength that best explains who won those maps; a map from last month counts more than one
        from last year (half as much after six months). Teams are measured against the level of the
        events they usually play and of their region, so a team that dominates a second division
        does not outrank the first division's best on that alone. Beside it runs a rating of the
        players, carried from team to team; the rating shown blends the two, 70 to 30.
      </p>
      <h3>Chance to win</h3>
      <p>
        From the two strengths: the chance to win one map, and from it the chance to win a best of
        one, three or five. When Kiming knows a team only from a few matches, the chance is drawn
        towards 50% and marked <em>rough</em>; when it knows too little, it says so instead of
        guessing.
      </p>
      <h3>Leagues and tier levels</h3>
      <p>
        A League of Legends league's figure is where a typical team of it stands, from every map its
        teams played, including against other leagues; its teams are measured against it. A league
        is shown only once enough of those meetings tie it to the others, and the percentage is the
        chance it stands above the next league down. For the other games, the figure is the level of
        each tier's events instead.
      </p>
      <h3>How good is it?</h3>
      <p>
        Tested on every series from March to November 2026, before each was played: the favourite
        won 66% of CS2 series, 70% of League and 74% of Rocket League, and when Kiming said 70%, the
        favourite won about 70% of the time.
      </p>
      <Calibration />
    </>
  );
}

/** Below 1 the chances were a little too sure, above it too shy (RATINGS-V2.md §3.2). */
const SLOPE_OK: [number, number] = [0.85, 1.15];
/** RATINGS-V2.md §4.9: the games whose finals are closer than their ratings say. */
const CLOSE_FINALS = new Set(["cs2", "dota2"]);

/**
 * The game's own facts, as facts: whether its finals run closer than ratings say, how well its
 * chances have matched what happened over the last year (the monthly calibration check, once
 * there is one), and the model's version.
 */
function GameFacts({ game }: { game: string }) {
  const check = useQuery({
    ...convexQuery(api.calibration.of, { game: game as "cs2" }),
    enabled: !!reader,
    retry: false,
  });
  const slope = check.data?.slope;
  const model = teamModelOf(true, strengthOptionsFor(game));
  return (
    <dl className="bx-about-facts">
      {CLOSE_FINALS.has(game) ? (
        <div>
          <dt>Finals</dt>
          <dd>Closer than ratings suggest</dd>
        </div>
      ) : null}
      {slope !== undefined ? (
        <div>
          <dt>Calibration</dt>
          <dd data-ok={slope >= SLOPE_OK[0] && slope <= SLOPE_OK[1] ? "" : undefined}>
            {slope.toFixed(2)}
            <small>{check.data!.n.toLocaleString("en")} series</small>
          </dd>
        </div>
      ) : null}
      <div>
        <dt>Model</dt>
        <dd>
          <code>{model}</code>
        </dd>
      </div>
    </dl>
  );
}

function Chess() {
  return (
    <>
      <h3>Chance of a result</h3>
      <p>
        From the two players' Kiming live ratings, with White's small edge (about 33 points). A live
        rating is the player's FIDE rating for the time control with every rated round since, after
        each round; in rapid and blitz it is half that list and half the standard one. Online events
        do not count. What a rating gap does not say is how likely a draw is: stronger players draw
        more often, and faster games less often, so the draw gets its own share by the players'
        level and the time control.
      </p>
      <h3>How good is it?</h3>
      <p>
        Set on the Lichess broadcasts of 2024 and tested on 430,713 games from January 2025 to
        November 2026, before each was played: it forecast better than FIDE's own lists in every
        time control, most of all in rapid and blitz.
      </p>
    </>
  );
}

/**
 * What the chances said against what happened, on the test window (RATINGS.md §6.2): each band
 * of the favourite's chance as a dot, on the line where said and seen agree.
 */
const BANDS: readonly [number, number][] = [
  // CS2, then League: the favourite's chance said, and how often it won, in percent.
  [54.9, 54.1],
  [64.8, 63.8],
  [74.6, 72.9],
  [84.3, 82.1],
  [93.4, 91.2],
  [54.7, 55.6],
  [64.8, 66.1],
  [74.6, 74.8],
  [84.6, 85.5],
  [93.7, 93.2],
];

function Calibration() {
  // 50% to 100% on both axes, in a square of 100 units with room for the figures.
  const at = (v: number) => ((v - 50) / 50) * 100;
  return (
    <figure className="bx-about-cal">
      <svg
        viewBox="-14 -6 124 124"
        role="img"
        aria-label="Said against seen: the dots follow the line"
      >
        {[50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={0} x2={100} y1={100 - at(v)} y2={100 - at(v)} className="bx-about-grid" />
            <text x={-4} y={100 - at(v) + 3} textAnchor="end">
              {v}%
            </text>
            <text x={at(v)} y={112} textAnchor="middle">
              {v}%
            </text>
          </g>
        ))}
        <line x1={0} y1={100} x2={100} y2={0} className="bx-about-line" />
        {BANDS.map(([said, won], i) => (
          <circle key={i} cx={at(said)} cy={100 - at(won)} r={2.6} />
        ))}
      </svg>
      <figcaption>
        Favourite's chance said, across; how often it won, up. CS2 and League series, March to
        November 2026.
      </figcaption>
    </figure>
  );
}
