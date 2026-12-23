import "./archive-game.css";

import { paceOf } from "@bearing/domain/chess-history";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { useOwnTitle } from "~/view/head";
import { roundWord, shownName, useArchivedGame, usePerson } from "~/data/history";
import { ChessGame } from "~/parts/chess/game";
import type { Seat } from "~/parts/chess/seat";
import { Meetings } from "~/parts/chess/meetings";
import { HistoryCredit, MARKED } from "~/parts/chess/archive";
import { eventName, longDay } from "~/view/history-days";
import { refKey } from "~/parts/chess/position-games";
import { fideSide } from "~/view/fide-side";
import { Back } from "~/parts/back";
import { useInAddress } from "~/ui/in-address";
import { CardSky } from "~/ui/sky/sky";
import { Disc } from "~/parts/marks/disc";
import { fact, Meta } from "~/ui/facts";
import { Problem } from "~/ui/problem";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";

const SPEEDS: Record<string, string> = { s: "Classical", r: "Rapid", b: "Blitz" };

/**
 * A title as FIDE awards them. The older records fill the field with other things ("NOT YET
 * AWARDED" for a player before their first title), which are not titles and are not shown.
 */
const titleOf = (raw: string) => (/^W?(GM|IM|FM|CM|NM)$/i.test(raw.trim()) ? raw.trim() : "");

/** A player at the top of the page: their face and name, and the way to their page. */
function SeatHead({
  id,
  raw,
  title,
  elo,
  at,
  picture,
}: {
  id: string;
  raw: string;
  title: string;
  elo: number;
  at: "w" | "b";
  /** Their picture on Commons, where Wikidata has one. */
  picture?: string;
}) {
  // The whole name, as the board under the card writes it.
  const { name } = shownName(raw);
  const body: ReactNode = (
    <>
      <Disc side={fideSide(id || `name-${raw}`, name, { image: picture })} size={56} />
      <span>
        <b>{name}</b>
        <small>
          <Meta facts={[fact.lead(at === "w" ? "White" : "Black"), titleOf(title), elo || ""]} />
        </small>
      </span>
    </>
  );
  return id ? (
    <Link to="/player/$playerId" params={{ playerId: id }} className="bx-ag-seat" data-at={at}>
      {body}
    </Link>
  ) : (
    <span className="bx-ag-seat" data-at={at}>
      {body}
    </span>
  );
}

/**
 * A game of the archive on the board: who played it, where and when, its moves with the clocks
 * and the engine's judgements that the broadcast carried, and where it came from.
 */
export function ArchivedGamePage({ gameId }: { gameId: string }) {
  const [ply, setPly] = useInAddress("ply");
  const g = useArchivedGame(gameId);
  // The players' pictures, from Wikidata: asked for at once, beside the header.
  const white = usePerson(g.header?.[1]);
  const black = usePerson(g.header?.[5]);
  useOwnTitle(
    g.header &&
      `${shownName(g.header[2]).family} vs ${shownName(g.header[6]).family}, ${longDay(g.header[0])}`,
  );
  if (g.state === "failed")
    return (
      <>
        <Back />
        <Problem onRetry={() => window.location.reload()}>
          The archive did not answer. It may be a moment away.
        </Problem>
      </>
    );
  if (g.state === "none")
    return (
      <>
        <Back />
        <Problem title="This game is not in the archive.">The link may be wrong.</Problem>
      </>
    );
  const h = g.header;
  if (!h) return <Waiting inner at="match" />;
  const [
    day,
    wp,
    wn,
    wt,
    we,
    bp,
    bn,
    bt,
    be,
    result,
    eco,
    opening,
    ,
    roundName,
    ,
    ,
    plies,
    speed,
    mark,
  ] = h;
  const marked = mark ? MARKED[mark] : undefined;
  const seat = (id: string, raw: string, title: string, elo: number, picture?: string): Seat => ({
    side: { ...fideSide(id || `name-${raw}`, shownName(raw).name, { image: picture }), short: "" },
    ...(titleOf(title) && { title: titleOf(title) }),
    ...(elo && { rating: elo }),
  });
  const outcome =
    result === "1-0" ? 0 : result === "0-1" ? 1 : result === "1/2-1/2" ? "draw" : undefined;
  const score =
    result === "1/2-1/2" ? "½–½" : result === "1-0" ? "1–0" : result === "0-1" ? "0–1" : "–";
  const round = roundWord(roundName);
  const moves = g.game?.[4] ? g.game[4].split(" ") : [];
  const archive = {
    source: g.source,
    id: gameId,
    day,
    result,
    indexed: mark !== "s",
    key: refKey(h),
    plies,
  };
  const url = g.round?.url ? `${g.round.url}/${gameId}` : undefined;
  const said =
    mark === "s"
      ? marked!.tag
      : outcome === undefined
        ? "No result"
        : outcome === "draw"
          ? "Draw"
          : `${shownName(outcome === 0 ? wn : bn).family} won`;
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <p className="bx-ag-line">
            <b>{eventName(g.event ?? "") || "A game of the archive"}</b>
            {[round, longDay(day), SPEEDS[paceOf(g.event ?? "", speed)]]
              .filter(Boolean)
              .map((said) => (
                <span key={said}>{said}</span>
              ))}
          </p>
          <div className="bx-ag-top">
            <SeatHead id={wp} raw={wn} title={wt} elo={we} at="w" picture={white.picture} />
            <span className="bx-ag-res" aria-label={said} data-marked={mark ? "" : undefined}>
              {score}
              {marked ? (
                <small>{marked.tag}</small>
              ) : outcome === undefined ? null : (
                <small>{said}</small>
              )}
            </span>
            <SeatHead id={bp} raw={bn} title={bt} elo={be} at="b" picture={black.picture} />
          </div>
        </div>
      </TopCard>
      <section className="bx-ag-board bx-chess-stage">
        {moves.length ? (
          <ChessGame
            name={`${Math.ceil(plies / 2)} moves`}
            start={ply}
            onPly={setPly}
            moves={moves}
            evals={g.game?.[6] ?? undefined}
            clocks={g.game?.[5] ?? undefined}
            live={false}
            result={outcome}
            white={seat(wp, wn, wt, we, white.picture)}
            black={seat(bp, bn, bt, be, black.picture)}
            opening={opening ? `${eco ? `${eco} ` : ""}${opening}` : undefined}
            archive={archive}
            // Wide, their earlier games stand under the board, where the page would be empty.
            below={<Meetings white={wp} black={bp} before={day || "0"} except={gameId} />}
            belowLast
          />
        ) : (
          <i className="bx-hx-wait" style={{ height: 420 }} />
        )}
      </section>
      {marked ? (
        <div className="bx-panel bx-hx-none bx-ag-mark">
          <b>{mark === "s" ? "A set position, not a game" : "An exhibition game"}</b>
          <span>{marked.says}</span>
        </div>
      ) : null}
      {/* The opening, its code and the count of moves stand with the board; here, only the way
          to the game where it was broadcast. */}
      {url ? (
        <div className="bx-panel bx-ag-facts">
          <a className="bx-pp-bm" href={url} target="_blank" rel="noreferrer">
            <b>On Lichess</b>
            <span />
            <ArrowUpRight size={16} aria-hidden />
          </a>
        </div>
      ) : null}
      <HistoryCredit game={url} sources={[g.source]} />
    </>
  );
}
