import "./about-ratings.css";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { Info, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ACTIVE_DAYS } from "@bearing/domain/predict";
import { api } from "../../convex/_generated/api";
import { reader } from "../lib/backend";
import { isRated } from "../lib/ratings";

import { useBackCloses } from "./back-closes";
import { Scorecard } from "./scorecard";

/**
 * "How this is worked out": the plain account of Kiming's ratings and chances
 * (docs/research/RATINGS.md §5.3 and §8), behind a small (i) beside what it explains, never as a
 * paragraph on the page. It opens as a sheet from the bottom on a phone and as a card in the
 * middle where there is room; the browser's own modal dialog keeps the focus inside it and
 * closes it on Escape, and Back closes it too. Under the backtest, how the chances have done since they began to be kept
 * (`scorecard.tsx`), read only while the sheet is open.
 */
export function AboutRatings({
  topic = "teams",
  game,
  on = "table",
  open: unranked = false,
  rebuilt = false,
}: {
  topic?: "teams" | "chess";
  /** Where it is opened: a table of ratings, a team's rating card, or a match's chance. */
  on?: "table" | "team" | "chance" | "history";
  /** Of a team's card: it has no place yet, or a new roster, which the sheet then explains. */
  open?: boolean;
  rebuilt?: boolean;
  /** The game it is opened from: its own facts close the sheet (RATINGS-V2.md §11.4). */
  game?: string;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const close = () => sheet.current?.close();
  // The game's own word, where the sheet is opened from one.
  const unit = !game ? "maps (or games)" : MAPS.has(game) ? "maps" : "games";
  useBackCloses(open, close);
  return (
    <>
      <button
        type="button"
        className="bx-about-i"
        aria-label={on === "chance" ? "How the chance is worked out" : "How to read this rating"}
        title={on === "chance" ? "How the chance is worked out" : "How to read this rating"}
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
            <h2 id={heading}>
              {on === "chance"
                ? "How the chance is worked out"
                : topic === "chess"
                  ? "How to read these ratings"
                  : "How to read this rating"}
            </h2>
            <button type="button" className="bx-about-x" aria-label="Close" onClick={close}>
              <X size={18} aria-hidden />
            </button>
          </header>
          {on === "chance" ? (
            <ChanceKey chess={topic === "chess"} />
          ) : topic === "chess" ? (
            <ChessKey />
          ) : on === "team" ? (
            <TeamKey unit={unit} unranked={unranked} rebuilt={rebuilt} />
          ) : on === "history" ? (
            <HistoryKey />
          ) : (
            <TeamsKey
              unit={unit}
              days={game ? (ACTIVE_DAYS[game] ?? 90) : undefined}
              valve={game === "cs2"}
            />
          )}
          <details
            className="bx-about-more"
            // Opened at the foot of the sheet, the text comes into view by itself.
            onToggle={(event) =>
              event.currentTarget.open &&
              event.currentTarget.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          >
            <summary>{on === "chance" ? "In detail" : "How it is worked out"}</summary>
            {topic === "chess" ? <Chess /> : <Teams />}
            {open && topic === "teams" && game && isRated(game) ? <GameFacts game={game} /> : null}
            {open ? <Scorecard topic={topic} /> : null}
          </details>
          <p className="bx-about-own">Kiming's own estimate, not an official ranking.</p>
        </div>
      </dialog>
    </>
  );
}

/** The games whose matches are counted in maps; the others are in games. */
const MAPS = new Set(["cs2", "valorant", "r6siege"]);

/** How to read a table of Kiming's ratings: every figure and word on it, in a line each. */
function TeamsKey({ unit, days, valve }: { unit: string; days?: number; valve?: boolean }) {
  return (
    <dl className="bx-about-key">
      <div>
        <dt>Rating</dt>
        <dd>
          How strong a team is now, from its results. Only the gap between two teams means
          something: 100 points more wins about 64% of {unit}, 200 points about 76%. A rating
          compares teams of one game only.
        </dd>
      </div>
      <div>
        <dt>±</dt>
        <dd>
          How far the rating may be off. Small when a team plays often; large when it is new. Where
          two teams' ranges overlap, their order could as well be the other way round.
        </dd>
      </div>
      <div>
        <dt>Change, 4 weeks</dt>
        <dd>
          Points gained or lost over the last four weeks; a dash for no match in that time, and
          &ldquo;New&rdquo; for a team not rated that long.
        </dd>
      </div>
      {valve ? (
        <div>
          <dt>Valve place</dt>
          <dd>
            The team's place in Valve's own ranking, which decides who is invited to the Majors;
            &ldquo;60+&rdquo; is below the 60 places Kiming reads.
          </dd>
        </div>
      ) : null}
      <div>
        <dt>Not ranked</dt>
        <dd>
          Teams without a series{" "}
          {days
            ? `in the last ${days} days`
            : "lately (90 days; 120 for League, Valorant and Siege)"}
          ; teams whose rating is still too uncertain for a place, after a change in the line-up or
          a long break, or against opponents Kiming knows little of; and teams whose roster has
          left: most of its players have since played for the team named beside it.
        </dd>
      </div>
    </dl>
  );
}

/** How to read a team's rating card: the figure, its line, and how the results went. */
function TeamKey({
  unit,
  unranked,
  rebuilt,
}: {
  unit: string;
  unranked: boolean;
  rebuilt: boolean;
}) {
  return (
    <dl className="bx-about-key">
      <div>
        <dt>Rating ±</dt>
        <dd>
          How strong the team is now, from its results, and how far that may be off. Only the gap to
          another team of the game means something: 100 points more wins about 64% of {unit}.
        </dd>
      </div>
      {unranked ? (
        <div>
          <dt>Not ranked yet</dt>
          <dd>
            The rating may be so far off that a place would mislead: after a change in the line-up
            or a long break, or with matches only against teams Kiming knows little of. It gets one
            as results come in.
          </dd>
        </div>
      ) : null}
      {rebuilt ? (
        <div>
          <dt>Rebuilt roster</dt>
          <dd>The team kept fewer than half of its players; its rating settles over ten series.</dd>
        </div>
      ) : null}
      <div>
        <dt>On the line</dt>
        <dd>
          Point at a day for its rating then, and the two halves it is mixed from: the team's own
          results, and those of its players wherever they played.
        </dd>
      </div>
      <div>
        <dt>Expected</dt>
        <dd>
          The series won and lost that its rating said beforehand. One or two more or fewer over ten
          series is luck.
        </dd>
      </div>
    </dl>
  );
}

/** How the history of a game's ratings is worked out: what the two lists count, and from what. */
function HistoryKey() {
  return (
    <dl className="bx-about-key">
      <div>
        <dt>Past months</dt>
        <dd>
          Every month is rated afresh from the results of up to two years before and after it, with
          the line-up the team had then. First place can differ from what a table showed at the
          time.
        </dd>
      </div>
      <div>
        <dt>#1 by year</dt>
        <dd>The team that stood first at the end of the most months of that year.</dd>
      </div>
      <div>
        <dt>Longest at #1</dt>
        <dd>The most months in a row a team stood first.</dd>
      </div>
      <div>
        <dt>Few results then</dt>
        <dd>
          From the first year of results Kiming holds, when it knew few teams: less sure than the
          rest.
        </dd>
      </div>
    </dl>
  );
}

/** How a match's chance comes about. */
function ChanceKey({ chess }: { chess: boolean }) {
  return (
    <dl className="bx-about-key">
      <div>
        <dt>Chance</dt>
        <dd>
          {chess
            ? "Who wins the game, and how likely a draw is, from the two players' live ratings, the colours and the time control."
            : "Who wins the whole match, from the two teams' Kiming ratings. A longer match (best of 5) favours the stronger team more than a single map or game does."}
        </dd>
      </div>
      <div>
        <dt>Gap</dt>
        <dd>
          {chess
            ? "Between equal players most games are drawn; a gap of 100 points is a clear edge."
            : "100 points between two teams is about 64% of maps or games won; the gap behind a 90% chance is large."}
        </dd>
      </div>
      <div>
        <dt>Before it starts</dt>
        <dd>The chance is worked out before the match and does not follow its score.</dd>
      </div>
    </dl>
  );
}

/** How to read Kiming's live chess ratings beside FIDE's. */
function ChessKey() {
  return (
    <dl className="bx-about-key">
      <div>
        <dt>FIDE</dt>
        <dd>The player's rating on FIDE's latest monthly list.</dd>
      </div>
      <div>
        <dt>Kiming live</dt>
        <dd>
          That rating with every FIDE-rated game played since the list, updated after each round.
          "Change vs FIDE" in the ranking, such as +6, is what those games won or lost; a dash is no
          change since the list. "#1" is the place in the ranking by this rating.
        </dd>
      </div>
      <div>
        <dt>Overall</dt>
        <dd>
          One figure across the time controls a player has been active in over the last year:
          classical counts four times, rapid twice, blitz once.
        </dd>
      </div>
    </dl>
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
      <h3>How good is it?</h3>
      <p>
        Tested on every series from March to November 2026, before each was played: the favourite
        won 66% of CS2 series, 70% of League and 74% of Rocket League, and when Kiming said 70%, the
        favourite won about 70% of the time.
      </p>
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
  return (
    <dl className="bx-about-facts">
      {CLOSE_FINALS.has(game) ? (
        <div>
          <dt>Finals</dt>
          <dd>Closer than the ratings suggest, and the chances allow for it</dd>
        </div>
      ) : null}
      {slope !== undefined ? (
        <div>
          <dt>Chances in the last year</dt>
          <dd data-ok={slope >= SLOPE_OK[0] && slope <= SLOPE_OK[1] ? "" : undefined}>
            {slope < SLOPE_OK[0]
              ? "A little too sure of the favourite"
              : slope > SLOPE_OK[1]
                ? "A little too shy of the favourite"
                : "As often right as they said"}
            <small>{check.data!.n.toLocaleString("en")} series</small>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

function Chess() {
  return (
    <>
      <h3>Live rating</h3>
      <p>
        FIDE publishes its lists once a month. Kiming starts from a player's rating there and moves
        it after every FIDE-rated game since: up for a result better than the two ratings expect,
        down for a worse one. The next list starts it afresh. Whoever has not played in a time
        control for a year leaves its table.
      </p>
      <h3>Chance of a result</h3>
      <p>
        From the two players' Kiming live ratings, with White's small edge (about 33 points). In
        rapid and blitz the chance rests half on that rating and half on the classical one, which
        says more about a player than few fast games do. Online events do not count. What a rating
        gap does not say is how likely a draw is: stronger players draw more often, and faster games
        less often, so the draw gets its own share by the players' level and the time control.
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
