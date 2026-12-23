import {
  type CSSProperties,
  memo,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CHESS_START, type GameResult, type Match, MATE, replayChess } from "@bearing/domain";
import { useNow } from "~/data/clock";
import { Board as ChessBoard } from "~/parts/chess/board/board";
import { ChessGame } from "~/parts/chess/game";
import type { Seat } from "~/parts/chess/seat";
import { chances, clock } from "~/parts/chess/judge";
import { follow, type Man, setUp } from "~/parts/chess/men";
import { Flag } from "~/parts/marks/flag";
import { Later } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import type { SideView } from "~/view/side";
import { usePrefs } from "~/viewer/prefs";
import { chessResult, gameOf } from "./games";
import { nameOfView, type TileProps, TileTools } from "./tile-tools";

/** The squares of a position as the board reads them, a8 first, from the first field of a FEN. */
function squaresOf(fen: string | undefined): string {
  const place = fen?.split(" ")[0];
  if (!place) return CHESS_START;
  let out = "";
  for (const ch of place) {
    if (ch === "/") continue;
    out += /\d/.test(ch) ? ".".repeat(Number(ch)) : ch;
  }
  return out.length === 64 ? out : CHESS_START;
}

interface Position {
  men: Man[];
  last?: { from: number; to: number };
  plies: number;
  /** The engine's judgement of the latest position, in pawns from White's side. */
  judged?: number;
}

function usePosition(game: GameResult | undefined): Position {
  const moves = game?.moves;
  const fen = game?.chess?.fen;
  const evals = game?.evals;
  const judged = evals?.length ? evals.at(-1) : game?.chess?.eval;
  return useMemo(() => {
    if (moves?.length) {
      const plies = replayChess(moves);
      const tracks = follow(plies);
      const last = plies.at(-1);
      return {
        men: tracks.at(-1) ?? setUp(),
        last: last ? { from: last.from, to: last.to } : undefined,
        plies: plies.length,
        judged,
      };
    }
    return { men: setUp(squaresOf(fen)), plies: 0, judged };
  }, [moves, fen, judged]);
}

/**
 * A player's clock as it stands this second: the time they had after their latest move, less
 * what they have spent since, when it is their move and the game is being played.
 */
function Clock({
  clocks,
  colour,
  plies,
  movedAt,
  running,
}: {
  clocks: number[] | undefined;
  colour: 0 | 1;
  plies: number;
  movedAt: number | undefined;
  running: boolean;
}) {
  const now = useNow();
  if (!clocks?.length) return null;
  let left: number | undefined;
  for (let i = Math.min(plies, clocks.length) - 1; i >= 0; i--) {
    if (i % 2 === colour && (clocks[i] ?? -1) >= 0) {
      left = clocks[i]!;
      break;
    }
  }
  if (left === undefined) return null;
  const ticking = running && plies % 2 === colour && !!movedAt;
  const shown = ticking ? Math.max(0, left - (now - movedAt!) / 1000) : left;
  return (
    <em
      className="wv-clock"
      data-on={ticking ? "" : undefined}
      data-low={shown < 60 ? "" : undefined}
    >
      {clock(shown)}
    </em>
  );
}

function SeatLine({
  side,
  board,
  children,
}: {
  side: SideView | undefined;
  board: Board;
  children?: ReactNode;
}) {
  const player = side?.id ? board.atlas.player(side.id) : undefined;
  return (
    <div className="wv-seat">
      <Flag country={player?.country} keep />
      {player?.title ? <i>{player.title}</i> : null}
      <b>{side?.name ?? "To be decided"}</b>
      {player?.rating ? <small>{player.rating.value}</small> : null}
      {children}
    </div>
  );
}

/** True for three minutes after a value first appears while the page is open. */
function useFresh(value: string | undefined): boolean {
  const before = useRef(value);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (value && !before.current) setAt(Date.now());
    before.current = value;
  }, [value]);
  useEffect(() => {
    if (!at) return;
    const timer = setTimeout(() => setAt(0), 3 * 60_000);
    return () => clearTimeout(timer);
  }, [at]);
  return !!at && !!value;
}

/** How far the bar fills for White, from 0 to 100. */
function shareOf(pawns: number): number {
  if (Math.abs(pawns) >= MATE) return pawns > 0 ? 100 : 0;
  return 50 + 50 * chances(pawns);
}

/** One board of chess, live: the position, the move just made, the clocks and the engine. */
export const ChessTile = memo(
  function ChessTile({ match, board, onFocus, onHide, mini }: TileProps) {
    const prefs = usePrefs();
    const view = board.view(match);
    const { game, index } = gameOf(match);
    const position = usePosition(view.veiled ? undefined : game);
    const first = game?.firstSide ?? 0;
    const white = view.sides[first];
    const black = view.sides[1 - first];
    const live = game?.status === "live" && match.status === "live";
    const result = view.veiled ? undefined : chessResult(game);
    const name = nameOfView(view);
    const many = match.games.length > 1;
    // A game decided while the viewer looks keeps a glow for a while, so that the eye finds it.
    const fresh = useFresh(result);
    const seat = (side: SideView | undefined, colour: 0 | 1) => (
      <SeatLine side={side} board={board}>
        {result ? null : (
          <Clock
            clocks={view.veiled ? undefined : game?.clocks}
            colour={colour}
            plies={position.plies}
            movedAt={game?.chess?.movedAt}
            running={live}
          />
        )}
      </SeatLine>
    );
    return (
      <article
        className="wv-tile wv-chess"
        data-mini={mini ? "" : undefined}
        data-done={result ? "" : undefined}
        data-fresh={fresh ? "" : undefined}
        data-on={board.atlas.isFollowed(match) ? "" : undefined}
      >
        <button
          type="button"
          className="wv-hit"
          data-match={match.id}
          onClick={onFocus}
          aria-label={`Focus ${name}`}
        />
        {seat(black, 1)}
        <div className="wv-boardrow">
          {/* Without a judgement the bar's place is empty: one half full would say the game is
              level. */}
          {position.judged === undefined ? (
            <span className="wv-eval" data-none="" aria-hidden />
          ) : (
            <span
              className="wv-eval"
              style={{ "--w": `${shareOf(position.judged)}%` } as CSSProperties}
              aria-hidden
            >
              <i />
            </span>
          )}
          <div className="bx-chess wv-cb" data-board={prefs.board}>
            <ChessBoard
              men={position.men}
              set={prefs.pieces}
              turned={false}
              last={position.last}
              label={`${name}: the position`}
            />
            {result ? <span className="wv-result">{result}</span> : null}
            {view.veiled && match.status !== "scheduled" ? (
              <span className="wv-veil">
                <Later size={mini ? "s" : "m"} id={match.id} />
              </span>
            ) : null}
          </div>
        </div>
        {seat(white, 0)}
        <div className="wv-foot">
          {live ? <Ping /> : null}
          <span>
            {many ? `${game?.label ?? `Game ${index + 1}`} · ` : ""}
            {live
              ? view.veiled
                ? "live"
                : position.plies
                  ? `move ${Math.floor(position.plies / 2) + 1}`
                  : // Its moves are not in yet, or none has been played.
                    game?.chess?.fen && !game.chess.fen.startsWith("rnbqkbnr/pppppppp/")
                    ? "live"
                    : "starting"
              : result
                ? position.plies
                  ? `${Math.ceil(position.plies / 2)} moves`
                  : "over"
                : match.status === "scheduled"
                  ? board.times.clock(match.scheduledAt)
                  : ""}
          </span>
          {mini ? null : <TileTools match={match} name={name} onHide={onHide} />}
        </div>
      </article>
    );
  },
  (a, b) =>
    a.match === b.match &&
    a.mini === b.mini &&
    a.board.now === b.board.now &&
    a.board.times === b.board.times &&
    a.board.atlas.world.competitors === b.board.atlas.world.competitors &&
    !!a.onHide === !!b.onHide &&
    a.board.atlas.world.follows === b.board.atlas.world.follows,
);

/** A game of chess in focus: the board to follow and look into, with its moves and engine. */
export function ChessFocus({ match, board }: { match: Match; board: Board }) {
  const view = board.view(match);
  const { game, index } = gameOf(match);
  const first = game?.firstSide ?? 0;
  const seat = (side: SideView | undefined): Seat => {
    const player = side?.id ? board.atlas.player(side.id) : undefined;
    return {
      side: side ?? view.sides[0]!,
      title: player?.title,
      rating: player?.rating?.value,
      country: player?.country,
    };
  };
  const result = chessResult(game);
  const outcome =
    game?.status === "live"
      ? `move ${game.chess?.move ?? 1}`
      : result
        ? result
        : match.status === "scheduled"
          ? `Starts ${board.times.clock(match.scheduledAt)}`
          : "";
  // Only the position is known, not the moves to it: the board as the store last had it. With
  // its result hidden the board is blurred between the two names, as on the wall.
  if (view.veiled || (game && !game.moves?.length && game.chess?.fen))
    return (
      <div className="wv-fenfocus">
        <ChessTile match={match} board={board} onFocus={() => {}} />
      </div>
    );
  if (!game)
    return (
      <div className="wv-none">
        <p>No move has been made yet.</p>
      </div>
    );
  const won = game.status === "finished" && game.winner !== undefined ? game.winner : undefined;
  return (
    <ChessGame
      key={`${match.id}:${index}`}
      name={match.games.length > 1 ? game.label : view.where}
      state={outcome}
      moves={game.moves ?? []}
      evals={game.evals}
      clocks={game.clocks}
      live={game.status === "live"}
      movedAt={game.chess?.movedAt}
      result={won === undefined ? undefined : won === "draw" ? "draw" : won === first ? 0 : 1}
      white={seat(view.sides[first])}
      black={seat(view.sides[1 - first])}
    />
  );
}
