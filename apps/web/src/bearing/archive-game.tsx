import "./pages-history.css";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { shownName, useArchivedGame, usePerson } from "../lib/history";
import { ChessGame, type Seat } from "./chess/game";
import { Meetings } from "./chess/meetings";
import { HistoryCredit, MARKED, eventName, longDay } from "./history";
import { fideSide } from "./lists";
import { Back } from "./links";
import { CardSky } from "./sky";
import { Disc, Problem, TopCard, Waiting } from "./ui";

const SPEEDS: Record<string, string> = { s: "Classical", r: "Rapid", b: "Blitz" };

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
  const { name, family } = shownName(raw);
  const body: ReactNode = (
    <>
      <Disc side={fideSide(id || `name-${raw}`, name, { image: picture })} size={56} />
      <span>
        <b>{family}</b>
        <small>{[title, elo || ""].filter(Boolean).join(" · ")}</small>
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
  const g = useArchivedGame(gameId);
  // The players' pictures, from Wikidata: asked for at once, beside the header.
  const white = usePerson(g.header?.[1]);
  const black = usePerson(g.header?.[5]);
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
    ...(title && { title }),
    ...(elo && { rating: elo }),
  });
  const outcome =
    result === "1-0" ? 0 : result === "0-1" ? 1 : result === "1/2-1/2" ? "draw" : undefined;
  const score =
    result === "1/2-1/2" ? "½–½" : result === "1-0" ? "1–0" : result === "0-1" ? "0–1" : "–";
  const round = roundName ? `Round ${roundName.replace(/^0+(?=\d)/, "")}` : "";
  const moves = g.game?.[4] ? g.game[4].split(" ") : [];
  const archive = { source: g.source, id: gameId, day, result, indexed: mark !== "s" };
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
      <Back parent={wp ? { kind: "player", id: wp } : undefined} />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <p className="bx-ag-line">
            <b>{eventName(g.event ?? "") || "A game of the archive"}</b>
            <span>{[round, longDay(day)].filter(Boolean).join(" · ")}</span>
          </p>
          <div className="bx-ag-top">
            <SeatHead id={wp} raw={wn} title={wt} elo={we} at="w" picture={white.picture} />
            <span className="bx-ag-res" aria-label={said} data-marked={mark ? "" : undefined}>
              {score}
              {marked ? <small>{marked.tag}</small> : null}
            </span>
            <SeatHead id={bp} raw={bn} title={bt} elo={be} at="b" picture={black.picture} />
          </div>
        </div>
      </TopCard>
      <section className="bx-ag-board bx-chess-stage">
        {moves.length ? (
          <ChessGame
            name={round || "The game"}
            state={`${said} · ${Math.ceil(plies / 2)} moves`}
            moves={moves}
            evals={g.game?.[6] ?? undefined}
            clocks={g.game?.[5] ?? undefined}
            live={false}
            result={outcome}
            white={seat(wp, wn, wt, we, white.picture)}
            black={seat(bp, bn, bt, be, black.picture)}
            opening={opening ? `${eco ? `${eco} ` : ""}${opening}` : undefined}
            archive={archive}
          />
        ) : (
          <i className="bx-hx-wait" style={{ height: 420 }} />
        )}
      </section>
      <Meetings white={wp} black={bp} before={day || "0"} except={gameId} />
      {marked ? (
        <div className="bx-panel bx-hx-none bx-ag-mark">
          <b>{mark === "s" ? "A set position, not a game" : "An exhibition game"}</b>
          <span>{marked.says}</span>
        </div>
      ) : null}
      <div className="bx-panel bx-ag-facts">
        {[
          ["Opening", opening || eco],
          ["ECO", opening ? eco : ""],
          ["Speed", SPEEDS[speed] ?? ""],
          ["Moves", String(Math.ceil(plies / 2))],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="bx-pp-bm">
              <b>{k}</b>
              <span />
              <span>{v}</span>
            </div>
          ))}
        {url ? (
          <a className="bx-pp-bm" href={url} target="_blank" rel="noreferrer">
            <b>On Lichess</b>
            <span />
            <ArrowUpRight size={16} aria-hidden />
          </a>
        ) : null}
      </div>
      <HistoryCredit game={url} sources={[g.source]} />
    </>
  );
}
