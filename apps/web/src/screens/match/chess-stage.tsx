import type { Match } from "@bearing/domain";
import { Eye } from "lucide-react";
import type { ReactNode } from "react";
import { useAtlas, useReveal } from "~/data/world/atlas";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { useWrittenGame } from "~/data/chess-live";
import { ChessGame } from "~/parts/chess/game";
import type { Seat } from "~/parts/chess/seat";
import { openingName } from "~/parts/chess/judge";
import { SeriesTable } from "~/parts/chess/series";
import { useInAddress } from "~/ui/in-address";
import { Meta, fact } from "~/ui/facts";

/**
 * Chess on a match's page: one board, as large as the page allows, for the game being
 * played or the last one that was. A match of several games is written out above the board
 * the way chess writes a match, and a press on one of its games puts that game on the board.
 */
export function ChessStage({
  view,
  match,
  board,
  below,
  belowLast,
  beside,
}: {
  view: MatchView;
  match: Match;
  board: Board;
  /** Something of the page's to stand with the board: under it, wide (`ChessGame`'s `below`). */
  below?: ReactNode;
  belowLast?: boolean;
  beside?: ReactNode;
}) {
  const atlas = useAtlas();
  const { sides } = view;
  const games = match.games;
  // The game that matters now: the one being played, or the latest that has begun.
  const live = games.findIndex((g) => g.status === "live");
  const begun = games.findLastIndex((g) => g.status !== "scheduled");
  const current = live >= 0 ? live : Math.max(begun, 0);
  const [picked, setPicked] = useInAddress("game");
  const [ply, setPly] = useInAddress("ply");
  const index = picked && games[picked - 1] ? picked - 1 : current;
  const stored = games[index];
  // A game whose moves the store has not kept is read from Lichess, alone: one that is over,
  // or one of a match the store lost track of (`lapse`).
  // Only once the match has been read whole: a list carries it without the moves.
  const missing =
    !board.loading &&
    (stored?.status === "finished" || !!match.lapsed) &&
    !stored?.moves?.length &&
    !!stored?.ref;
  const read = useWrittenGame(missing ? stored.ref : undefined);
  const said = missing ? read[stored.ref!.split("/").at(-1)!] : undefined;
  const game =
    stored && said
      ? {
          ...stored,
          moves: said.moves,
          evals: said.evals ?? stored.evals,
          clocks: said.clocks ?? stored.clocks,
        }
      : stored;
  if (!game) return null;

  const first = game.firstSide ?? 0;
  const seat = (side: SideView | undefined): Seat => {
    const player = side?.id ? atlas.player(side.id) : undefined;
    return {
      side: side ?? sides[0]!,
      title: player?.title,
      rating: player?.rating?.value,
      country: player?.country,
    };
  };
  const parts = game.detail?.split(" · ") ?? [];
  const named =
    parts.length > 1 || !/^\d+ moves$|^move \d+$/.test(parts[0] ?? "") ? parts[0] : undefined;
  const opening = named ? openingName(named) : undefined;
  const length = game.status === "finished" ? parts.find((p) => /^\d+ moves$/.test(p)) : undefined;
  const winner = typeof game.winner === "number" ? sides[game.winner]?.label : undefined;
  // A game being played is told once, in the card over the board (whose move, who is better).
  const outcome =
    game.status === "live"
      ? ""
      : game.status === "scheduled"
        ? match.lapsed
          ? "Result pending"
          : "to come"
        : games.length === 1 && !view.solo
          ? // Who won stands in the card over the board.
            length
          : `${game.winner === "draw" ? "Draw" : `${winner ?? ""} won`}${length ? ` · ${length}` : ""}`;
  const result =
    game.status !== "finished" || game.winner === undefined
      ? undefined
      : game.winner === "draw"
        ? ("draw" as const)
        : game.winner === first
          ? 0
          : 1;

  return (
    <section className="bx-chess-stage">
      {games.length > 1 ? (
        <>
          <div className="bx-cap">
            <span>The match</span>
            <span>{Math.max(match.bestOf, games.length)} games</span>
          </div>
          <div className="bx-series bx-series-pick">
            <SeriesTable
              match={match}
              sides={sides}
              board={board}
              picked={index}
              onPick={(to) => {
                setPly(undefined);
                setPicked(to + 1);
              }}
            />
          </div>
        </>
      ) : null}
      {game.moves?.length ? (
        <ChessGame
          // A game picked from the row is another game: the board starts on it afresh.
          key={index}
          name={game.label}
          state={outcome}
          start={ply}
          onPly={setPly}
          moves={game.moves}
          evals={game.evals}
          clocks={game.clocks}
          live={game.status === "live"}
          movedAt={game.chess?.movedAt}
          result={result}
          white={seat(sides[first])}
          black={seat(sides[1 - first])}
          opening={opening}
          below={below}
          belowLast={belowLast}
          beside={beside}
        />
      ) : (
        <>
          <div className="bx-cap">
            <Meta facts={[fact.lead(game.label)]} />
            <Meta facts={[outcome]} />
          </div>
          <p className="bx-chess-none">
            {opening ? `${opening}. ` : ""}
            {sides[first]?.name} {game.status === "finished" || match.lapsed ? "had" : "has"} the
            white pieces.
            {game.status === "live" ? " No move has been made yet." : ""}
          </p>
          <div className="bx-cols2 bx-mp-cols" data-board="">
            <div>{beside}</div>
            <div>{below}</div>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * In the board's place while the viewer hides scores: the position would tell how the game is
 * going, so the board is shown only once they ask for this game.
 */
export function ChessVeiled({ matchId }: { matchId: string }) {
  const reveal = useReveal();
  return (
    <section className="bx-chess-stage">
      <div className="bx-chess-veiled">
        <b>The board is hidden with the scores</b>
        <button type="button" className="bx-btn" data-k="main" onClick={() => reveal(matchId)}>
          <Eye size={16} aria-hidden />
          Show this game
        </button>
      </div>
    </section>
  );
}
