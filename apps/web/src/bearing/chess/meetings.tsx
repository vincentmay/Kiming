import "./explorer.css";

import { type HistoryGame, daysApart } from "@bearing/domain/chess-history";
import { dayOrdinal } from "@bearing/domain/positions";
import { Link } from "@tanstack/react-router";
import { hintGame, shownName, usePlayerHistory } from "../../lib/history";
import type { Meeting } from "../../lib/meetings";
import { eventName, longDay } from "../history";
import { Meta } from "../ui";

const MAX = 5;
const SPEEDS: Record<string, string> = { r: "Rapid", b: "Blitz" };

/** The archive may date a game by the first day of its event: this near, it is the same event. */
const SAME_EVENT = 10;

/**
 * The archive's games between two chess players as meetings, seen from the first of them; not
 * those around the days in `told`, which the events at hand tell already.
 */
export function archivedMeetings(
  games: HistoryGame[] | undefined,
  other: string,
  told: Iterable<string>,
): (Meeting & { archived: HistoryGame })[] {
  const days = [...told];
  const known = (g: HistoryGame) =>
    !!g.day && days.some((day) => g.day.length > 4 && daysApart(g.day, day) <= SAME_EVENT);
  return (games ?? [])
    .filter((g) => g.opponent?.id === other && !g.mark && g.result !== "u" && !known(g))
    .map((g) => ({
      at: g.day,
      event: eventName(g.event),
      score: g.result === "d" ? [0.5, 0.5] : g.result === "w" ? [1, 0] : [0, 1],
      winner: g.result === "d" ? undefined : g.result === "w" ? 0 : 1,
      archived: g,
    }));
}

/**
 * Beside a game of the archive: the two players' games before it, as things stood, with the
 * score between them and the latest of the games.
 */
export function Meetings({
  white,
  black,
  before,
  except,
}: {
  /** The players' ids (`fide-…`, `wd-…`); nothing is shown without both. */
  white: string | undefined;
  black: string | undefined;
  /** The game's day. Only games certainly before it count. */
  before: string;
  /** The game itself, which is not one of their games before it. */
  except?: string;
}) {
  const wanted = !!white && !!black && white !== black && !white.startsWith("name-");
  const history = usePlayerHistory(wanted ? white : "");
  if (!wanted || history.state !== "ready" || !history.games) return null;
  // The game's own start, against the end of each other game's day or year.
  const start = dayOrdinal(before, false);
  const games = history.games.filter(
    (g) =>
      g.opponent?.id === black &&
      g.id !== except &&
      !(except && g.copies?.includes(except)) &&
      !g.mark &&
      // What came after it does not count; an undated one cannot tell.
      !!g.day &&
      dayOrdinal(g.day, true) < start,
  );
  if (!games.length) return null;
  const won = games.filter((g) => g.result === "w").length;
  const lost = games.filter((g) => g.result === "l").length;
  const drawn = games.filter((g) => g.result === "d").length;
  const me = history.player ? shownName(history.player.name).family : "White";
  const them = shownName(games[0]!.opponent!.name).family;
  return (
    <section className="bx-meet">
      <div className="bx-cap">
        <span>Their games before this one</span>
        <Meta facts={[`${games.length} game${games.length === 1 ? "" : "s"}`]} />
      </div>
      <div className="bx-panel bx-meet-in">
        <div
          className="bx-meet-score"
          aria-label={`${me} won ${won}, ${drawn} drawn, ${them} won ${lost}`}
        >
          <span>
            <b className="bx-num">{won}</b>
            {me}
          </span>
          <span>
            <b className="bx-num">{drawn}</b>
            Drawn
          </span>
          <span>
            <b className="bx-num">{lost}</b>
            {them}
          </span>
        </div>
        <div className="bx-meet-list">
          {games.slice(0, MAX).map((g) => (
            <Game key={g.id} g={g} me={me} them={them} />
          ))}
        </div>
        {history.player ? (
          <Link to="/player/$playerId" params={{ playerId: white! }} className="bx-meet-all">
            All of {me}’s games
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function Game({ g, me, them }: { g: HistoryGame; me: string; them: string }) {
  const [w, b] = g.colour === 0 ? [me, them] : [them, me];
  const score =
    g.result === "d"
      ? "½–½"
      : g.result === "u"
        ? "–"
        : (g.result === "w") === (g.colour === 0)
          ? "1–0"
          : "0–1";
  return (
    <Link
      to="/game/$gameId"
      params={{ gameId: g.id }}
      className="bx-ex-game"
      onClick={() => hintGame(g)}
    >
      <span>
        <b>
          {w} – {b}
        </b>
        <small>
          {[longDay(g.day), SPEEDS[g.speed], eventName(g.event)].filter(Boolean).join(" · ")}
        </small>
      </span>
      <i />
      <em>{score}</em>
    </Link>
  );
}
