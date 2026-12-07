import "./explorer.css";

import type { HistoryGame } from "@bearing/domain/chess-history";
import { dayOrdinal } from "@bearing/domain/positions";
import { Link } from "@tanstack/react-router";
import { hintGame, shownName, usePlayerHistory } from "../../lib/history";
import { eventName, longDay } from "../history";
import { Meta } from "../ui";

const MAX = 5;
const SPEEDS: Record<string, string> = { r: "Rapid", b: "Blitz" };

/**
 * The two players' games against each other in the archive: the score between them and the
 * latest of their games. For a game of the archive, only the games before it, as things stood.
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
  /** For a game of the archive: its day. Only games certainly before it count. */
  before?: string;
  /** The game itself, which is not one of their games before it. */
  except?: string;
}) {
  const wanted = !!white && !!black && white !== black && !white.startsWith("name-");
  const history = usePlayerHistory(wanted ? white : "");
  if (!wanted || history.state !== "ready" || !history.games) return null;
  // A game of the archive: its own start, against the end of each other game's day or year.
  const start = before ? dayOrdinal(before, false) : 0;
  const games = history.games.filter(
    (g) =>
      g.opponent?.id === black &&
      g.id !== except &&
      !g.mark &&
      // A game of the archive: what came after it does not count; an undated one cannot tell.
      (!before || (!!g.day && dayOrdinal(g.day, true) < start)),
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
        <span>{before ? "Their games before this one" : "Their games"}</span>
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
            <Meeting key={g.id} g={g} me={me} them={them} />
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

function Meeting({ g, me, them }: { g: HistoryGame; me: string; them: string }) {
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
          {[SPEEDS[g.speed], eventName(g.event), longDay(g.day)].filter(Boolean).join(" · ")}
        </small>
      </span>
      <i />
      <em>{score}</em>
    </Link>
  );
}
