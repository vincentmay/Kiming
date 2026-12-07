import {
  CHESS_START,
  type GameResult,
  MATE,
  type Match,
  embedOf,
  mainStream,
  replayChess,
  winnerOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, EyeOff, Maximize2, Play, Volume2, VolumeX } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePrefs } from "../lib/prefs";
import { useNow } from "../lib/world";
import type { Board } from "./board";
import { Board as ChessBoard } from "./chess/board";
import { ChessGame, type Seat } from "./chess/game";
import { chances, clock } from "./chess/judge";
import { type Man, follow, setUp } from "./chess/men";
import type { MatchView, SideView } from "./model";
import { Disc, Flag, Later, Ping, Tick } from "./ui";

/*
 * The pieces of the multi-view: a board of chess or a match of a team game as a tile, small
 * enough for forty of them on one screen, and the same game large, in focus.
 */

// ---- Chess ----

/** The game of a match that the tile shows: the one being played, or the latest that began. */
export function gameOf(match: Match): { game: GameResult | undefined; index: number } {
  const live = match.games.findIndex((g) => g.status === "live");
  const begun = match.games.findLastIndex((g) => g.status !== "scheduled");
  const index = live >= 0 ? live : Math.max(begun, 0);
  return { game: match.games[index], index };
}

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

/** Who won a game of chess as chess writes it, White first; undefined while it is played. */
export function chessResult(game: GameResult | undefined): string | undefined {
  if (!game || game.status !== "finished" || game.winner === undefined) return undefined;
  if (game.winner === "draw") return "½–½";
  return game.winner === (game.firstSide ?? 0) ? "1–0" : "0–1";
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
      <b>{side?.name ?? "TBD"}</b>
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
function shareOf(pawns: number | undefined): number {
  if (pawns === undefined) return 50;
  if (Math.abs(pawns) >= MATE) return pawns > 0 ? 100 : 0;
  return 50 + 50 * chances(pawns);
}

/** The tools on a tile, over its corner: open the match, take it off the screen. */
function TileTools({
  match,
  name,
  onHide,
  children,
}: {
  match: Match;
  name: string;
  onHide?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="wv-tools">
      {children}
      <Link
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="wv-tool"
        aria-label={`Open ${name}`}
        title="Open the match"
      >
        <ArrowUpRight size={15} aria-hidden />
      </Link>
      {onHide ? (
        <button
          type="button"
          className="wv-tool"
          onClick={onHide}
          aria-label={`Hide ${name}`}
          title="Hide from this view"
        >
          <EyeOff size={15} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

function nameOfView(view: MatchView): string {
  const [a, b] = view.sides;
  return a && b && !view.solo ? `${a.name} v ${b.name}` : view.tournament.name;
}

interface TileProps {
  match: Match;
  board: Board;
  onFocus: () => void;
  onHide?: () => void;
  /** The tile is small, in the rail beside a game in focus. */
  mini?: boolean;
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
        <button type="button" className="wv-hit" onClick={onFocus} aria-label={`Focus ${name}`} />
        {seat(black, 1)}
        <div className="wv-boardrow">
          <span
            className="wv-eval"
            style={{ "--w": `${shareOf(position.judged)}%` } as CSSProperties}
            aria-hidden
          >
            <i />
          </span>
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
                <Later size="s" id={match.id} />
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
              ? position.plies
                ? `move ${Math.floor(position.plies / 2) + 1}`
                : "starting"
              : result
                ? position.plies
                  ? `${Math.ceil(position.plies / 2)} moves`
                  : "over"
                : match.status === "scheduled"
                  ? board.times.clock(match.scheduledAt)
                  : ""}
          </span>
        </div>
        {mini ? null : <TileTools match={match} name={name} onHide={onHide} />}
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
  if (!game || view.veiled)
    return (
      <div className="wv-none">
        {view.veiled ? <Later id={match.id} /> : <p>No move has been made yet.</p>}
      </div>
    );
  // Only the position is known, not the moves to it: the board as the store last had it.
  if (!game.moves?.length && game.chess?.fen)
    return (
      <div className="wv-fenfocus">
        <ChessTile match={match} board={board} onFocus={() => {}} />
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

// ---- Team games and races ----

function host(): string {
  return typeof location === "undefined" ? "localhost" : location.hostname;
}

/**
 * The player for a match's main broadcast at a width, muted or not, or undefined where it
 * cannot play in the page (no broadcast, a platform without a player, Twitch under 400 px).
 */
/** The broadcast a match is watched on here: its main one, in the viewer language where it has one. */
function streamItem(match: Match) {
  return mainStream(match, typeof navigator === "undefined" ? "en" : navigator.language);
}

export function streamOf(match: Match, width: number, muted: boolean): string | undefined {
  const item = streamItem(match);
  if (!item) return undefined;
  const embed = embedOf(item, host());
  if (!embed || (embed.minWidth && width < embed.minWidth)) return undefined;
  const url = new URL(embed.src);
  if (muted) {
    if (url.hostname.includes("youtube")) url.searchParams.set("mute", "1");
    else url.searchParams.set("muted", "true");
  }
  return url.toString();
}

/** Whether a match has a broadcast at all, played here or not. */
export function hasStream(match: Match): boolean {
  return !!streamItem(match);
}

/** The score of a match, as large as it is drawn: the series, or the field's leaders. */
function Scoreboard({ view, board, big }: { view: MatchView; board: Board; big?: boolean }) {
  const { match, sides } = view;
  const [a, b] = sides;
  const where = view.status.replace(/^Live( · )?/, "");
  if (view.solo || !a || !b) {
    const leaders = view.standings.slice(0, big ? 6 : 4);
    return (
      <div className="wv-field">
        {leaders.map((s, i) => (
          <div key={s.side.id ?? i}>
            <span>{view.veiled ? "" : i + 1}</span>
            <Disc side={s.side} size={big ? 26 : 20} />
            <b>{s.side.name}</b>
            {view.veiled ? null : <em>{s.points}</em>}
          </div>
        ))}
        {where ? <small>{where}</small> : null}
      </div>
    );
  }
  const won = match.status === "finished" ? winnerOf(match) : undefined;
  const figure =
    view.veiled && match.status !== "scheduled" ? (
      <Later size={big ? "l" : "m"} id={match.id} />
    ) : match.status === "scheduled" && !view.resumes ? (
      <span className="wv-time">{board.times.clock(match.scheduledAt)}</span>
    ) : view.headline.length === 2 ? (
      <span className="wv-num">
        {view.live ? <Tick>{view.headline[0] ?? ""}</Tick> : view.headline[0]}
        <i>:</i>
        {view.live ? <Tick>{view.headline[1] ?? ""}</Tick> : view.headline[1]}
      </span>
    ) : (
      <span className="wv-words">{view.headline.join(" ")}</span>
    );
  const side = (s: SideView, index: number) => (
    <span className="wv-side" data-lost={typeof won === "number" && won !== index ? "" : undefined}>
      <Disc side={s} size={big ? 64 : 40} />
      <b>{big ? s.name : s.label}</b>
    </span>
  );
  return (
    <div className="wv-duel">
      {side(a, 0)}
      <span className="wv-mid">
        {figure}
        {where ? <small>{where}</small> : null}
      </span>
      {side(b, 1)}
    </div>
  );
}

/** The maps or games of a series as small marks: what is done, what is on, what may come. */
function Maps({ view }: { view: MatchView }) {
  const { match, sides } = view;
  if (view.solo || view.veiled || match.games.length < 2 || match.games.length > 7) return null;
  return (
    <div className="wv-maps">
      {match.games.map((g, i) => {
        const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
        return (
          <span
            key={i}
            data-k={g.status === "live" ? "now" : g.status === "scheduled" ? "open" : undefined}
            title={g.label}
          >
            {won ? <i style={{ background: won.color }} /> : null}
            {g.label.replace(/^(Map|Game) /, "")}
            {g.scores && g.status !== "scheduled" ? <b>{g.scores.join("–")}</b> : null}
          </span>
        );
      })}
    </div>
  );
}

/** The colours of the two sides, for the screen of a match that is not being shown. */
function skyOf(view: MatchView): CSSProperties {
  const [a, b] = view.sides;
  const tone = (s: SideView | undefined) =>
    s?.color?.startsWith("#") ? s.color : "var(--k-indigo-500)";
  return {
    "--ca": tone(a),
    "--cb": view.solo ? "var(--k-indigo-700)" : tone(b),
    "--ev": view.tournament.colors?.primary ?? "var(--k-indigo-600)",
  } as CSSProperties;
}

/**
 * A match of a team game or a race as a tile: a screen that shows the score large, or the
 * broadcast once the viewer asks for it, and a line under it with the event and the maps.
 */
export function MatchTile({
  match,
  board,
  onFocus,
  onHide,
  mini,
  width,
  playing,
  sound,
  onPlay,
  onSound,
}: TileProps & {
  /** The width the tile is drawn at, for whether its broadcast can play in it. */
  width: number;
  playing: boolean;
  sound: boolean;
  onPlay: (on: boolean) => void;
  onSound: () => void;
}) {
  const view = board.view(match);
  const name = nameOfView(view);
  const src = playing ? streamOf(match, width, !sound) : undefined;
  const can = !mini && !!streamOf(match, width, true);
  const elsewhere = !mini && !can && hasStream(match);
  return (
    <article
      className="wv-tile wv-match"
      data-mini={mini ? "" : undefined}
      data-done={match.status === "finished" ? "" : undefined}
      data-on={board.atlas.isFollowed(match) ? "" : undefined}
    >
      <div className="wv-screen" style={skyOf(view)}>
        {src ? (
          <iframe
            key={src}
            src={src}
            title={`${name}: broadcast`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <>
            <button
              type="button"
              className="wv-hit"
              onClick={onFocus}
              aria-label={`Focus ${name}`}
            />
            <Scoreboard view={view} board={board} />
            {mini ? null : <Maps view={view} />}
          </>
        )}
      </div>
      <div className="wv-bar">
        {view.live ? <Ping /> : null}
        <span className="wv-where">
          <b>{view.tournament.short || view.tournament.name}</b>
          <small>{view.where}</small>
        </span>
        {src || mini ? (
          <span className="wv-mini-score">
            {view.veiled ? <Later size="s" id={match.id} /> : view.headline.join(":")}
          </span>
        ) : null}
      </div>
      {mini ? null : (
        <TileTools match={match} name={name} onHide={onHide}>
          {src ? (
            <button
              type="button"
              className="wv-tool"
              onClick={onSound}
              aria-label={sound ? "Mute" : "Sound on"}
              title={sound ? "Mute" : "Sound on"}
            >
              {sound ? <Volume2 size={15} aria-hidden /> : <VolumeX size={15} aria-hidden />}
            </button>
          ) : null}
          {src ? (
            <button
              type="button"
              className="wv-tool"
              onClick={onFocus}
              aria-label={`Focus ${name}`}
              title="Focus"
            >
              <Maximize2 size={14} aria-hidden />
            </button>
          ) : null}
          {can ? (
            <button
              type="button"
              className="wv-tool"
              data-k={src ? "on" : undefined}
              onClick={() => onPlay(!src)}
              aria-label={src ? "Stop the broadcast" : "Play the broadcast"}
              title={src ? "Stop the broadcast" : "Play the broadcast"}
            >
              <Play size={14} aria-hidden data-fill="" />
            </button>
          ) : elsewhere ? (
            <a
              className="wv-tool"
              href={streamItem(match)!.url}
              target="_blank"
              rel="noreferrer"
              aria-label="Watch the broadcast on its own site"
              title="Watch on its own site"
            >
              <Play size={14} aria-hidden />
            </a>
          ) : null}
        </TileTools>
      )}
    </article>
  );
}

/**
 * A match of a team game in focus: its broadcast, large, where the viewer asks for it, the
 * score, the maps, and the way to everything else on the match's own page.
 */
export function MatchFocus({
  match,
  board,
  width,
  playing,
  onPlay,
}: {
  match: Match;
  board: Board;
  width: number;
  playing: boolean;
  onPlay: (on: boolean) => void;
}) {
  const view = board.view(match);
  const src = playing ? streamOf(match, width, false) : undefined;
  const can = !!streamOf(match, width, false);
  const item = streamItem(match);
  return (
    <div className="wv-mfocus">
      <div className="wv-screen wv-screen-big" style={skyOf(view)}>
        {src ? (
          <iframe
            key={src}
            src={src}
            title={`${nameOfView(view)}: broadcast`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <>
            <Scoreboard view={view} board={board} big />
            {can ? (
              <button type="button" className="wv-play" onClick={() => onPlay(true)}>
                <Play size={16} aria-hidden data-fill="" />
                Watch {item?.label ?? "the broadcast"}
              </button>
            ) : item ? (
              <a className="wv-play" href={item.url} target="_blank" rel="noreferrer">
                <Play size={16} aria-hidden />
                Watch on {item.label}
                <ArrowUpRight size={15} aria-hidden />
              </a>
            ) : null}
          </>
        )}
      </div>
      {src ? <Scoreboard view={view} board={board} /> : null}
      <Maps view={view} />
    </div>
  );
}
